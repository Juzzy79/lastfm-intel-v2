# Tiny no-cache static server for the Last.FM Intel app.
# The default http.server lets browsers heuristically cache JS, which hides
# edits during active development. This forces every response to be fresh.
import http.server, socketserver, sys, os

# Serve this script's own folder no matter where python was launched from.
os.chdir(os.path.dirname(os.path.abspath(__file__)))

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8765

class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
        self.send_header('Pragma', 'no-cache')
        self.send_header('Expires', '0')
        super().end_headers()

socketserver.TCPServer.allow_reuse_address = True
with socketserver.TCPServer(('', PORT), NoCacheHandler) as httpd:
    print(f'No-cache static server on http://127.0.0.1:{PORT}')
    httpd.serve_forever()
