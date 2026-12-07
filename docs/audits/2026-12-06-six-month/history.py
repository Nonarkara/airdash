"""Read-only AirDash historical aggregates. Usage: history.py ARCHIVE SNAPSHOT LOGS OUTPUT."""
import csv
import datetime as dt
import json
import re
import sqlite3
import sys
from collections import defaultdict
from pathlib import Path

archive, snapshot, logs, output = map(Path, sys.argv[1:])
zone = dt.timezone(dt.timedelta(hours=7))
edges = [dt.datetime(2026, m, 6, tzinfo=zone) for m in range(6, 13)]
def utc(t):
    return t.astimezone(dt.UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")

def reader(path):
    con = sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)
    con.execute("PRAGMA query_only=ON")
    return con

with reader(archive) as db, reader(snapshot) as hot:
    result = {"bins_utc": list(map(utc, edges)), "archive_overlap": [], "monthly_counts": []}
    records = db.execute("""
        SELECT src_id,source,started_at,ok,rows_seen,rows_new
        FROM ingest_runs WHERE system='airdash' AND started_at>=? AND started_at<?""",
        (utc(edges[0]), utc(edges[-1]))).fetchall()
    by_id = {row[0]:row for row in records}
    print("Archive ingestion rows:", len(records), flush=True)
    mismatches = 0
    hot_only = 0
    for row in hot.execute("""
        SELECT id,source,started_at,ok,rows_seen,rows_new
        FROM ingest_runs WHERE started_at>=? AND started_at<?""",
        (utc(edges[0]), utc(edges[-1]))):
        if row[0] in by_id:
            mismatches += row != by_id[row[0]]
        else:
            hot_only += 1
            by_id[row[0]] = row
    result["ingest_overlap"] = {"hot_only":hot_only,"mismatches":mismatches}
    binned = defaultdict(list)
    first_last = defaultdict(list)
    for _,source,started,ok,seen,new in by_id.values():
        stamp = dt.datetime.fromisoformat(started).astimezone(zone)
        first_last[source].append(stamp)
        for start,end in zip(edges,edges[1:]):
            if start <= stamp < end:
                binned[source,start.date().isoformat()].append((stamp,ok,seen,new))
                break

    with (output/"ingestion.csv").open("w") as fh:
        out = csv.writer(fh)
        out.writerow(["source","bin_start_bangkok","recorded_runs","ok","failed","ok_zero_rows_seen",
                      "days_with_record","largest_gap_between_recorded_runs_minutes","first_in_window","last_in_window"])
        for source, times in sorted(first_last.items()):
            for start in edges[:-1]:
                rows = sorted(binned[source,start.date().isoformat()])
                gaps = [(b[0]-a[0]).total_seconds()/60 for a,b in zip(rows,rows[1:])]
                out.writerow([source,start.date().isoformat(),len(rows),sum(r[1]==1 for r in rows),
                              sum(r[1]==0 for r in rows),sum(r[1]==1 and r[2]==0 for r in rows),
                              len({r[0].date() for r in rows}),round(max(gaps),1) if gaps else "",
                              min(times).isoformat(),max(times).isoformat()])

    print("Ingestion matrix written", flush=True)
    with (output/"pm-coverage.csv").open("w") as fh:
        out = csv.writer(fh)
        out.writerow(["source","bin_start","distinct_observed_site_hours","known_site_hours",
                      "eligible_retrospective_site_hours","observed_sites","raw_rows"])
        for source in ("air4thai","gistda_pm25"):
            stations = [r[0] for r in db.execute("""
                SELECT DISTINCT station_key FROM stations
                WHERE system='airdash' AND source=?""",(source,))]
            sites = {}
            for station in stations:
                kw=(source,station,edges[0].isoformat(timespec="minutes")[:16],edges[-1].isoformat(timespec="minutes")[:16])
                rows=db.execute("""
                    SELECT substr(obs_time,1,13),count(*) FROM readings INDEXED BY idx_ar_readings_series
                    WHERE system='airdash' AND source=? AND station_key=? AND metric='pm25'
                    AND obs_time>=? AND obs_time<? GROUP BY 1 ORDER BY 1""",kw).fetchall()
                if rows: sites[station]={dt.datetime.fromisoformat(t+":00").replace(tzinfo=zone):n for t,n in rows}
            for start,end in zip(edges,edges[1:]):
                observed=eligible=present=raw=0
                for hours in sites.values():
                    n=sum(start<=t<end for t in hours)
                    observed+=n
                    present+=n>0
                    raw+=sum(k for t,k in hours.items() if start<=t<end)
                    eligible+=max(0, int((min(end,max(hours)+dt.timedelta(hours=1))-max(start,min(hours))).total_seconds()/3600))
                known=(77 if source=="gistda_pm25" else len(sites))*int((end-start).total_seconds()/3600)
                out.writerow([source,start.date(),observed,known,eligible,present,raw])

            for day in ("2026-08-15","2026-12-04"):
                picked=sorted(sites)[:3]
                for station in picked:
                    arc=db.execute("""
                        SELECT src_id,obs_time,value FROM readings INDEXED BY idx_ar_readings_series
                        WHERE system='airdash' AND source=? AND station_key=? AND metric='pm25'
                        AND obs_time>=? AND obs_time<? ORDER BY obs_time""",
                        (source,station,day+"T00",day+"T24")).fetchall()
                    rows=hot.execute("""
                        SELECT id,obs_time,value FROM readings WHERE source=? AND station_key=?
                        AND metric='pm25' AND obs_time>=? AND obs_time<? ORDER BY obs_time""",
                        (source,station,day+"T00",day+"T24")).fetchall()
                    result["archive_overlap"].append([source,day,len(arc),len(rows),len(set(arc)&set(rows))])
            print(f"{source} station hours and overlap written", flush=True)

    for name,needle in (("backup","backup run complete"),("offsite","ok: uploaded")):
        days=set()
        for line in (logs/(name+".log")).read_text(errors="replace").splitlines():
            if needle in line and re.match(r"\[\d{4}-\d{2}-\d{2}T",line):
                days.add(line[1:11])
        result[name+"_date_counts"]=[[str(s.date()),sum(str(s.date())<=x<str(e.date()) for x in days)]
            for s,e in zip(edges,edges[1:])]
        result[name+"_first_last"]= [min(days),max(days)] if days else []

data=defaultdict(set)
for line in (logs/"watchdog.log").read_text(errors="replace").splitlines():
    if not line.startswith("[2026-"): continue
    stamp=dt.datetime.fromisoformat(line[1:line.index("]")])
    if not edges[0]<=stamp<edges[-1]: continue
    if "ok: public domain" in line: data[stamp.replace(minute=0,second=0)].add("ok")
    if "PROBLEM: air.nonarkara.org unreachable" in line: data[stamp.replace(minute=0,second=0)].add("failed")
result["public_watchdog_bins"]=[]
for start,end in zip(edges,edges[1:]):
    rows=[r for t,r in data.items() if start<=t<end]
    result["public_watchdog_bins"].append([str(start.date()),int((end-start).total_seconds()/3600),
        sum(r=={"ok"} for r in rows),sum(r=={"failed"} for r in rows),sum(len(r)>1 for r in rows)])
result["public_watchdog_first_last"]=[min(data).isoformat(),max(data).isoformat()] if data else []
failures=sorted(t for t,states in data.items() if "failed" in states)
result["public_watchdog_failure_hours"]=[t.isoformat() for t in failures]
(output/"history.json").write_text(json.dumps(result,indent=2)+"\n")
