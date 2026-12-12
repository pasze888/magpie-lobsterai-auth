// LobsterAI 的推理端点永远以 SSE 作答，即使请求写了 stream:false。
// 这里把字节流切成 {event, data} 记录，两种情形都由上层决定怎么用。
//
// 搬到本插件的原因：请求管线要能
//   1. 从 200 的 SSE 里认出错误帧并还原成真正的 HTTP 状态码；
//   2. 对非流式请求把分片重组成一个完整的 chat.completion。
//
// 来源：Jasery/opencode-lobster-auth 的 lib/sse.mjs（MIT，Copyright (c) 2026 Jasery），
// 本仓库只做格式化与注释补充。见 NOTICE。

const decoder = new TextDecoder();

export async function* sse(body) {
  let buf = "";
  let event = "";
  let data = [];

  // 一条空行结束一个事件；没有 data 的事件（只有注释）不产出
  const flush = () => {
    if (data.length === 0) {
      event = "";
      return null;
    }
    const rec = { event, data: data.join("\n") };
    event = "";
    data = [];
    return rec;
  };

  const feed = (raw) => {
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    if (line === "") return flush();
    if (line.startsWith(":")) return null; // 注释 / keep-alive
    const i = line.indexOf(":");
    const field = i === -1 ? line : line.slice(0, i);
    let value = i === -1 ? "" : line.slice(i + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "event") event = value;
    else if (field === "data") data.push(value);
    return null;
  };

  for await (const chunk of body) {
    buf += typeof chunk === "string" ? chunk : decoder.decode(chunk, { stream: true });
    for (;;) {
      const cr = buf.indexOf("\r");
      const nl = buf.indexOf("\n");
      if (cr === -1 && nl === -1) break;
      let end;
      let width;
      if (cr === -1 || (nl !== -1 && nl < cr)) {
        end = nl;
        width = 1;
      } else {
        // A trailing CR may be the first half of CRLF: wait for the next chunk.
        if (cr === buf.length - 1) break;
        end = cr;
        width = buf[cr + 1] === "\n" ? 2 : 1;
      }
      const rec = feed(buf.slice(0, end));
      buf = buf.slice(end + width);
      if (rec) yield rec;
    }
  }
  buf += decoder.decode();
  if (buf !== "") {
    const rec = feed(buf.endsWith("\r") ? buf.slice(0, -1) : buf);
    if (rec) yield rec;
  }
  const last = flush();
  if (last) yield last;
}

// 先把窥探阶段暂存的记录回放，再接着读底层流；下游取消/出错时继续关闭底层。
export async function* chain(held, it) {
  try {
    yield* held;
    for (;;) {
      const n = await it.next();
      if (n.done) return;
      yield n.value;
    }
  } finally {
    await it.return?.();
  }
}
