/**
 * A PAUSED CALL'S LATER PARTS ARE HEARD (L106, 10-23): a stand-in Claude stream on this machine (no key, no model, $0) whose first part
 * ends paused (pause_turn) and whose second holds a code run and text. Every part's events, code runs and words must reach the call's
 * watchers (the upload's stuck-connection timer and round cap listen to them), and the joined reply counts both parts. Fails otherwise.
 */
import http from "node:http";
import type { AddressInfo } from "node:net";

let n = 0;
const ev = (res: http.ServerResponse, type: string, data: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
const server = http.createServer((req, res) => {
  req.resume();
  req.on("end", () => {
    n++;
    res.writeHead(200, { "content-type": "text/event-stream" });
    ev(res, "message_start", { message: { id: `msg_${n}`, type: "message", role: "assistant", model: "claude-opus-5-5", content: [], stop_reason: null, stop_sequence: null,
      usage: { input_tokens: 10, output_tokens: 1, cache_read_input_tokens: 100, cache_creation_input_tokens: 0 }, container: { id: "cnt_1", expires_at: "2099-01-01T00:00:00Z" } } });
    ev(res, "content_block_start", { index: 0, content_block: { type: "text", text: "" } });
    ev(res, "content_block_delta", { index: 0, delta: { type: "text_delta", text: n === 1 ? "part one\n" : "part two\n" } });
    ev(res, "content_block_stop", { index: 0 });
    if (n > 1) {
      ev(res, "content_block_start", { index: 1, content_block: { type: "server_tool_use", id: "srvtoolu_1", name: "code_execution", input: {} } });
      ev(res, "content_block_delta", { index: 1, delta: { type: "input_json_delta", partial_json: "{\"code\":\"print(1)\"}" } });
      ev(res, "content_block_stop", { index: 1 });
      ev(res, "content_block_start", { index: 2, content_block: { type: "code_execution_tool_result", tool_use_id: "srvtoolu_1", content: { type: "code_execution_result", stdout: "1\n", stderr: "", return_code: 0, content: [] } } });
      ev(res, "content_block_stop", { index: 2 });
    }
    ev(res, "message_delta", { delta: { stop_reason: n === 1 ? "pause_turn" : "end_turn", stop_sequence: null }, usage: { output_tokens: n === 1 ? 50 : 70 } });
    ev(res, "message_stop", {});
    res.end();
  });
});
await new Promise<void>((ok) => server.listen(0, "127.0.0.1", () => ok()));
process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
process.env.ANTHROPIC_API_KEY = "stand-in-local";
delete process.env.ANTHROPIC_WORKSPACE_ID;
const { invokeLLM } = await import("../server/_core/llm");
const seen = { codeRuns: 0, text: "" };
const out = await invokeLLM({ model: "claude-opus-5-5", purpose: "check.paused", codeExecution: true, messages: [{ role: "user", content: "check" }] as never,
  onText: (t: string) => { seen.text += t; }, onCodeRun: () => { seen.codeRuns++; } });
server.close();
const fails = [
  n !== 2 ? `the paused call was sent ${n} time(s), not 2` : "",
  seen.codeRuns !== 1 ? `the second part's code run reached the watchers ${seen.codeRuns} time(s), not once` : "",
  !seen.text.includes("part two") ? "the second part's words did not reach the watchers" : "",
  out.usage?.completion_tokens !== 120 ? `the joined reply counts ${out.usage?.completion_tokens} written tokens, not both parts' 120` : "",
].filter(Boolean);
if (fails.length) { console.error(`check-paused-stream: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-paused-stream: a paused call's later parts reach its watchers (code run, words), and both parts are counted");
process.exit(0);
