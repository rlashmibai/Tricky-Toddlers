import { createApiApp } from "./_api.mjs";

let cachedApp = null;
let initError = null;

function getApp() {
  if (cachedApp) return cachedApp;
  if (initError) throw initError;
  try {
    cachedApp = createApiApp();
    return cachedApp;
  } catch (err) {
    initError = err;
    throw err;
  }
}

export default function handler(req, res) {
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };

    res.once("finish", done);
    res.once("close", done);

    try {
      if (req.url && req.url.startsWith("/api/index")) {
        req.url = req.url.replace(/^\/api\/index(?:\.mjs|\.ts)?/, "/api") || "/api";
      }
      const app = getApp();
      app(req, res, (err) => {
        if (err) {
          console.error("Vercel API Express next(err):", err);
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader("Content-Type", "application/json");
            res.end(
              JSON.stringify({
                error: "Server error. Please retry in a moment.",
                errorCode: "UPSTREAM_ERROR",
                details: err?.message || String(err),
              })
            );
          } else if (!res.writableEnded) {
            res.end();
          }
        }
        done();
      });
    } catch (err) {
      console.error("Vercel API bootstrap/handler error:", err);
      if (!res.headersSent) {
        res.statusCode = 500;
        res.setHeader("Content-Type", "application/json");
        res.end(
          JSON.stringify({
            error: "Server initialization error. Please retry in a moment.",
            errorCode: "UPSTREAM_ERROR",
            details: err?.message || String(err),
          })
        );
      } else if (!res.writableEnded) {
        res.end();
      }
      done();
    }
  });
}
