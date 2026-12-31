# -*- coding: utf-8 -*-
"""考研政治 App 数据、DOM ID、静态资源与 Headless Chrome 浏览器端到端校验"""
import functools
import http.server
import json
import os
import re
import socketserver
import subprocess
import threading

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WWW = os.path.join(ROOT, "www")
CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        pass


def check_dataset_and_static():
    data_path = os.path.join(WWW, "data", "politics_chapters.json")
    data = json.load(open(data_path, "r", encoding="utf-8"))
    chapters = data["chapters"]
    assert len(chapters) == 26, f"Expected 26 chapters, got {len(chapters)}"

    choice_cnt = 0
    essay_cnt = 0
    for ch in chapters:
        assert ch["choiceKeyCount"] >= 1
        assert len(ch["mindmap"]["branches"]) >= 3
        for p in ch["points"]:
            assert "isChoiceKey" in p and "isEssayKey" in p
            if p["isChoiceKey"]:
                choice_cnt += 1
            if p["isEssayKey"]:
                essay_cnt += 1
                assert p.get("essayGuide"), f"Missing essayGuide on {p['id']}"

    assert choice_cnt == data["stats"]["choiceKeys"]
    assert essay_cnt == data["stats"]["essayKeys"]

    html = open(os.path.join(WWW, "index.html"), "r", encoding="utf-8").read()
    app_js = open(os.path.join(WWW, "js", "app.js"), "r", encoding="utf-8").read()
    html_ids = set(re.findall(r'id="([^"]+)"', html))
    js_ids = set(re.findall(r'\$\("([^"]+)"\)', app_js))
    missing = sorted(js_ids - html_ids)
    assert not missing, f"DOM IDs missing in index.html: {missing}"

    for rel in re.findall(r'(?:src|href)="(\./[^"]+)"', html):
        assert os.path.exists(os.path.normpath(os.path.join(WWW, rel))), f"Missing asset {rel}"

    print(f"[PASS] Dataset (26 chapters, 104 points, {choice_cnt} choice, {essay_cnt} essay) & {len(js_ids)} DOM IDs verified")


def check_browser_e2e():
    handler = functools.partial(QuietHandler, directory=ROOT)
    socketserver.TCPServer.allow_reuse_address = True
    srv = socketserver.TCPServer(("127.0.0.1", 0), handler)
    port = srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        r1 = subprocess.run(
            [CHROME, "--headless=new", "--disable-gpu", "--no-sandbox", "--virtual-time-budget=4000", "--dump-dom", f"http://127.0.0.1:{port}/tests/test_runner.html"],
            capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=25,
        )
        m = re.search(r'<pre id="result">(.*?)</pre>', r1.stdout, re.S)
        assert m, f"No JS test result: {r1.stderr[:300]}"
        out = m.group(1).strip()
        print("=== BROWSER JS UNIT TESTS ===")
        print(out)
        assert out.startswith("ALL_POLITICS_TESTS_PASSED"), "JS tests failed!"

        r2 = subprocess.run(
            [CHROME, "--headless=new", "--disable-gpu", "--no-sandbox", "--virtual-time-budget=4000", "--dump-dom", f"http://127.0.0.1:{port}/www/index.html"],
            capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=25,
        )
        dom = r2.stdout
        assert 'id="loadingView" class="loading-overlay hidden"' in dom, "loadingView still visible"
        assert "唯物论" in dom, "Today's chapter 1 did not render"
        assert "重点选择题" in dom and "重点问答题" in dom, "Choice/Essay badges missing"
        assert dom.count('class="fc-col') == 7, "7-day forecast missing"
        assert dom.count('class="map-card"') == 26, f"Expected 26 map cards, got {dom.count('class=\"map-card\"')}"
        assert dom.count('class="bank-item"') == 104, f"Expected 104 bank items, got {dom.count('class=\"bank-item\"')}"
        print("[PASS] Headless Chrome DOM render verified (26 map cards, 104 bank points, 7-day forecast, choice/essay badges)")
    finally:
        srv.shutdown()
        srv.server_close()


if __name__ == "__main__":
    check_dataset_and_static()
    check_browser_e2e()
    print("ALL VERIFICATION CHECKS PASSED!")
