# Report readiness in the health endpoint

The local HTTP service needs to tell a caller when it is ready. `GET /health`
must continue to return HTTP 200 and JSON with `"status": "ok"`. Add a JSON
boolean field `ready` with the value `true`. Preserve the response content type,
startup behavior, and unrelated routes.
