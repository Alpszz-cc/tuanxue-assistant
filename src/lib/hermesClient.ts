export interface ModelMessage { role: 'system' | 'user' | 'assistant'; content: string }
const DEEPSEEK_MODEL = 'deepseek-flash';
export class DeepSeekRequestError extends Error {
  constructor(readonly status: number) {
    super(status === 503 ? '本地服务尚未配置 DEEPSEEK_API_KEY。'
      : status === 401 || status === 403 ? 'DeepSeek 服务端鉴权失败，请检查本地配置。'
      : status === 402 ? 'DeepSeek 账号余额不足，请充值后重试。'
      : status === 429 ? 'DeepSeek 请求过于频繁，请稍后重试。'
      : status >= 500 ? 'DeepSeek 服务暂不可用，请稍后重试。'
      : 'DeepSeek 请求失败（HTTP ' + status + '），请重试。');
  }
}
export interface StreamOptions { provider?: 'deepseek'; jsonOutput?: boolean; signal?: AbortSignal; onToken?: (text: string) => void; onProgress?: () => void; timeoutMs?: number }
export function createSSEParser(onData: (event: string, data: string) => void) {
  let buffer = '';
  const consume = (frame: string) => {
    let event = 'message'; const data: string[] = [];
    for (const line of frame.split(/\r?\n/)) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
    }
    if (data.length) onData(event, data.join('\n'));
  };
  return { push(chunk: string) {
    buffer += chunk;
    let boundary: RegExpExecArray | null;
    while ((boundary = /\r?\n\r?\n/.exec(buffer))) { consume(buffer.slice(0, boundary.index)); buffer = buffer.slice(boundary.index + boundary[0].length); }
  }, finish() { if (buffer.trim()) consume(buffer); buffer = ''; } };
}
export async function chatCompletion(messages: ModelMessage[], options: StreamOptions = {}): Promise<string> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  options.signal?.addEventListener('abort', abort, { once: true });
  if (options.signal?.aborted) controller.abort();
  const timer = setTimeout(abort, options.timeoutMs ?? 60000);
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  try {
    const deepSeek = options.provider === 'deepseek';
    const response = await fetch(deepSeek ? '/deepseek/chat/completions' : '/hermes/v1/chat/completions', {
      method: 'POST', signal: controller.signal, cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(deepSeek ? { model: DEEPSEEK_MODEL, stream: true, messages, thinking: { type: 'disabled' }, max_tokens: options.jsonOutput ? 1400 : 800,
          ...(options.jsonOutput ? { response_format: { type: 'json_object' }, temperature: 0 } : {}) }
        : { model: typeof __HERMES_MODEL__ === 'string' ? __HERMES_MODEL__ : 'tuanxue', stream: true, messages }),
    });
    if (!response.ok) {
      if (deepSeek) throw new DeepSeekRequestError(response.status);
      throw new Error(`智能体接口 HTTP ${response.status}`);
    }
    if (!response.body) throw new Error('接口没有响应流');
    let content = ''; let done = false;
    const append = (text: string) => { content += text; options.onToken?.(text); };
    if (!response.headers.get('content-type')?.includes('text/event-stream')) {
      const data = await response.json(); append(data.choices?.[0]?.message?.content ?? '');
    } else {
      const decoder = new TextDecoder(); reader = response.body.getReader();
      const parser = createSSEParser((event, data) => {
        if (event === 'hermes.tool.progress') { options.onProgress?.(); return; }
        if (data.trim() === '[DONE]') { done = true; return; }
        if (done) return;
        const frame = JSON.parse(data); const token = frame.choices?.[0]?.delta?.content;
        if (typeof token === 'string') append(token);
      });
      while (!done) { const chunk = await reader.read(); if (chunk.done) break; parser.push(decoder.decode(chunk.value, { stream: true })); }
      parser.push(decoder.decode()); parser.finish();
    }
    if (options.provider === 'deepseek' && response.headers.get('content-type')?.includes('text/event-stream') && !done) throw new Error('DeepSeek 响应流意外中断');
    if (!content.trim()) throw new Error('智能体返回空内容');
    return content;
  } catch (error) {
    if (options.provider === 'deepseek' && controller.signal.aborted && !options.signal?.aborted) throw new Error('DeepSeek 响应超时，请重试。');
    throw error;
  } finally { clearTimeout(timer); options.signal?.removeEventListener('abort', abort); if (reader) { await reader.cancel().catch(() => {}); reader.releaseLock(); } }
}
export async function testConnection(signal?: AbortSignal): Promise<string> {
  const response = await fetch('/hermes/v1/models', { signal: signal ?? AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}：请检查服务地址、凭据及服务是否运行`);
  const data = await response.json();
  if (!Array.isArray(data.data) || !data.data.length) throw new Error('接口没有返回模型列表');
  return data.data.map((item: { id: string }) => item.id).join('、');
}

export async function testDeepSeekConnection(): Promise<void> {
  const response = await fetch('/deepseek/models', { signal: AbortSignal.timeout(10000), cache: 'no-store' });
  if (!response.ok) throw new DeepSeekRequestError(response.status);
  const data = await response.json();
  if (!Array.isArray(data.data) || !data.data.some((item: { id: string }) => item.id === DEEPSEEK_MODEL)) throw new Error('服务端凭据未返回 deepseek-flash 模型');
}
