#!/usr/bin/env python3
"""Tell Bing (and other IndexNow search engines) which pages changed.

Usage:
  python3 tools/indexnow.py changed <old_commit> <new_commit>   # pages changed by a push
  python3 tools/indexnow.py all                                  # every page in sitemap.xml

Only public pages listed in sitemap.xml are ever submitted, so private pages
(ad landing pages, review and referral forms) are never sent. The key file
<KEY>.txt at the site root proves to search engines that we own the site.
"""
import json, os, re, subprocess, sys, time, urllib.request

HOST = "mindmetab.com"
KEY = "5a92b41577098ee5355819034781a3dc"
KEY_URL = f"https://{HOST}/{KEY}.txt"
ENDPOINT = "https://api.indexnow.org/indexnow"


def sitemap_urls():
    return re.findall(r"<loc>([^<]+)</loc>", open("sitemap.xml", encoding="utf8").read())


def path_to_url(path):
    if path == "index.html":
        return f"https://{HOST}/"
    if path.endswith("/index.html"):
        return f"https://{HOST}/{path[:-len('index.html')]}"
    return f"https://{HOST}/{path}"


def changed_urls(old, new):
    if not old or set(old) == {"0"}:
        return []
    out = subprocess.run(["git", "diff", "--name-only", old, new], capture_output=True, text=True, check=True).stdout
    public = set(sitemap_urls())
    urls = []
    for p in out.split():
        if p.endswith(".html"):
            u = path_to_url(p)
            if u in public:
                urls.append(u)
        elif p == "sitemap.xml":
            pass
    # the articles index and feed change with every new article
    if any(u.startswith(f"https://{HOST}/resources/") for u in urls):
        idx = f"https://{HOST}/resources/"
        if idx in public and idx not in urls:
            urls.append(idx)
    return sorted(set(urls))


def wait_for_key(tries=20, delay=15):
    """The site redeploys after a push; wait until the key file is live."""
    for _ in range(tries):
        try:
            with urllib.request.urlopen(KEY_URL, timeout=20) as r:
                if r.read().decode().strip() == KEY:
                    return True
        except Exception:
            pass
        time.sleep(delay)
    return False


def submit(urls):
    body = json.dumps({"host": HOST, "key": KEY, "keyLocation": KEY_URL, "urlList": urls}).encode()
    req = urllib.request.Request(ENDPOINT, data=body, headers={"Content-Type": "application/json; charset=utf-8"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status
    except urllib.error.HTTPError as e:
        return e.code


def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else "all"
    urls = sitemap_urls() if mode == "all" else changed_urls(sys.argv[2], sys.argv[3])
    if not urls:
        print("INDEXNOW nothing to submit")
        return 0
    print(f"INDEXNOW {len(urls)} url(s):", *urls, sep="\n  ")
    if not wait_for_key():
        print("INDEXNOW FAIL key file not reachable at", KEY_URL)
        return 1
    time.sleep(30)  # let the new pages finish deploying
    code = submit(urls)
    # 200 = accepted, 202 = accepted (key check pending); anything else is a failure
    print(f"INDEXNOW HTTP {code}", "OK" if code in (200, 202) else "FAIL")
    return 0 if code in (200, 202) else 1


if __name__ == "__main__":
    sys.exit(main())
