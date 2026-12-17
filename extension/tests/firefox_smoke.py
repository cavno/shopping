# Real-Firefox smoke test of the built Firefox package (not part of `node --test`).
#   node scripts/build-extension.mjs firefox
#   pip install selenium fastapi uvicorn
#   FIREFOX_BIN=/path/to/firefox GECKODRIVER=/path/to/geckodriver python3 extension/tests/firefox_smoke.py
# Checks, in a headless Firefox:
#  - fake item.jd.com page (via HTTP proxy) -> hook.js (MAIN world) + bridge.js store the review
#  - background event page answers PP_TASK_CHECK and fetches the backend with moz-extension origin (CORS)
import json, os, re, threading, time, sys, http.server, socketserver
import uvicorn
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from selenium import webdriver
from selenium.webdriver.firefox.options import Options
from selenium.webdriver.firefox.service import Service

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
regex = re.search(r'allow_origin_regex=r"([^"]+)"', open(f"{ROOT}/backend/app/main.py").read()).group(1)
seen = []
app = FastAPI()
app.add_middleware(CORSMiddleware, allow_origins=[], allow_origin_regex=regex, allow_methods=["*"], allow_headers=["*"])
@app.get("/api/v1/tasks/next")
async def nxt(req: Request):
    seen.append(("tasks", req.headers.get("origin")))
    return {"task": None}
@app.get("/api/v1/deleted-topics")
async def dele(req: Request):
    seen.append(("deleted", req.headers.get("origin")))
    return {"deleted": [], "now": "2026-12-17T00:00:00Z"}
import socket
_s = socket.socket(); _s.bind(("127.0.0.1", 0)); API_PORT = _s.getsockname()[1]; _s.close()
threading.Thread(target=lambda: uvicorn.run(app, host="127.0.0.1", port=API_PORT, log_level="warning"), daemon=True).start()

PAGE = """<!doctype html><html><head><meta charset=utf-8><title>JD test</title></head><body>商品
<script>setTimeout(()=>fetch('http://api.m.jd.com/?functionId=pc_club_productPageComments').then(r=>r.json()).then(j=>document.title='loaded '+j.comments.length),1500)</script></body></html>""".encode()
JSON_ = json.dumps({"comments": [{"id": 1001, "content": "用了一个月，烘干后衣服不皱，噪音50分贝左右", "creationTime": "2026-10-01 10:00:00", "score": 5, "nickname": "j***1"}]}).encode()
class Proxy(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        body, ct = (JSON_, "application/json") if "api.m.jd.com" in self.path else (PAGE, "text/html; charset=utf-8")
        self.send_response(200); self.send_header("Content-Type", ct); self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)
    def log_message(self, *a): pass
srv = socketserver.ThreadingTCPServer(("127.0.0.1", 0), Proxy); srv.daemon_threads = True
PROXY_PORT = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()

UUID = "11111111-2222-3333-4444-555555555555"
o = Options(); o.add_argument("-headless"); o.binary_location = os.environ.get("FIREFOX_BIN", "firefox")
for k, v in {"network.proxy.type": 1, "network.proxy.http": "127.0.0.1", "network.proxy.http_port": PROXY_PORT,
             "network.proxy.no_proxies_on": "127.0.0.1", "extensions.webextensions.uuids": json.dumps({"purepick@cavno.org": UUID})}.items():
    o.set_preference(k, v)
d = webdriver.Firefox(options=o, service=Service(os.environ.get("GECKODRIVER", "geckodriver"), service_args=["--allow-system-access"]))
ok = True
def ext(page):
    url = f"moz-extension://{UUID}/{page}"
    with d.context(d.CONTEXT_CHROME):
        d.execute_script("gBrowser.loadURI(Services.io.newURI(arguments[0]), {triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal()})", url)
    time.sleep(1.5)
try:
    d.install_addon(f"{ROOT}/dist/extension/firefox", temporary=True)  # selenium 4.x
    time.sleep(2)
    ext("popup.html")
    print("popup title:", d.title, "| has openCollect:", bool(d.find_elements("id", "openCollect")))
    d.execute_async_script("const cb=arguments[1]; chrome.storage.local.set({serverUrl:'http://127.0.0.1:'+arguments[0]}).then(()=>cb(1))", API_PORT)
    r = d.execute_async_script("const cb=arguments[0]; chrome.runtime.sendMessage({type:'PP_TASK_CHECK'}).then(cb,e=>cb('ERR '+e))")
    print("PP_TASK_CHECK ->", r); time.sleep(1)
    print("backend saw:", seen)
    if not any(o_ and o_.startswith("moz-extension://") for _, o_ in seen): ok = False; print("FAIL: backend not reached from extension")
    d.get("http://item.jd.com/100012345678.html"); time.sleep(5)
    print("jd page title:", d.title)
    ext("label.html")
    st = d.execute_async_script("const cb=arguments[0]; chrome.storage.local.get(null).then(cb)")
    items = {k: v for k, v in st.items() if k.startswith("item:")}
    print("stored items:", {k: (v.get("site"), v.get("content", "")[:12]) for k, v in items.items()})
    if "item:jd:1001" not in items: ok = False; print("FAIL: review not captured")
    for e in d.get_log("browser") if hasattr(d, "get_log") else []: print(e)
finally:
    d.quit()
print("RESULT", "PASS" if ok else "FAIL"); sys.exit(0 if ok else 1)
