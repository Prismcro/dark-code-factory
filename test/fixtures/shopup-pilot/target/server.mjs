import { createServer } from "node:http"

createServer((req, res) => {
  if (req.method !== "GET" || req.url !== "/health") {
    res.writeHead(404).end()
    return
  }
  res.writeHead(200, { "content-type": "application/json" })
  res.end(JSON.stringify({ status: "ok" }))
}).listen(3000, "0.0.0.0")
