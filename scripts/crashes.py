# Prints where programs crashed on this Mac, from the reports macOS writes. Used by .github/workflows/build.yml.
import glob, json, os, time

time.sleep(15)
seen = glob.glob(os.path.expanduser("~/Library/Logs/DiagnosticReports/*.ips")) + glob.glob("/Library/Logs/DiagnosticReports/*.ips")
print(len(seen), "crash reports")
for f in seen:
    try:
        head, body = open(f).read().split("\n", 1)
        r = json.loads(body)
        if "usedImages" not in r:
            continue
        images = r["usedImages"]
        print("==", os.path.basename(f), r.get("captureTime"), r.get("termination", {}).get("indicator"))
        frames = r.get("lastExceptionBacktrace") or r["threads"][r["faultingThread"]]["frames"]
        for x in frames[:28]:
            print("   ", images[x["imageIndex"]].get("name"), x.get("symbol", hex(x["imageOffset"])), flush=True)
    except Exception as e:
        print(f, e)
