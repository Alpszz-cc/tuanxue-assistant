import assert from 'node:assert/strict';
import { chatCompletion, createSSEParser } from '../src/lib/hermesClient';
import { answer, buildMessages } from '../src/lib/answerEngine';
import { DEEPSEEK_SOUL, IDENTITY_REPLY, OUT_OF_SCOPE_REPLY, MISSING_EVIDENCE_REPLY } from '../src/lib/deepseek-soul';
import { SEED_DOCS } from '../src/data/seed';
const POLICY_DOC = { ...SEED_DOCS[0], id: 'uploaded-policy', title: '武汉大学哲学学院综合素质测评实施细则（2022修订版）', source: 'upload' as const, content: '第三条 志愿服务依制度计入综合测评。' };
const frames: string[][] = [];
const parser = createSSEParser((event, data) => frames.push([event, data]));
for (const part of ['event: hermes.tool.progress\r', '\ndata: 进度\r\n\r', '\ndata: abc\n\ndata: [DONE]\n\n']) parser.push(part);
assert.deepEqual(frames, [['hermes.tool.progress', '进度'], ['message', 'abc'], ['message', '[DONE]']]);
const originalFetch = globalThis.fetch;
try {
  let progress = 0; let streamed = '';
  globalThis.fetch = async () => new Response('event: hermes.tool.progress\ndata: {"content":"SECRET-PROGRESS"}\n\ndata: {"choices":[{"delta":{"content":"你好"}}]}\n\ndata: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
  assert.equal(await chatCompletion([], { onToken: (text) => streamed += text, onProgress: () => progress++ }), '你好');
  assert.equal(progress, 1); assert.equal(streamed, '你好');
  const fakeKey = 'fixture-not-a-secret';
  const directRequest = { question: '志愿服务在综测里怎么加分', docs: [POLICY_DOC], deepSeekKey: fakeKey };
  let networkCalls = 0;
  globalThis.fetch = async () => { networkCalls++; throw new Error('network down'); };
  await assert.rejects(answer({...directRequest, deepSeekKey: ' '}), /请先连接/);
  assert.equal(networkCalls, 0);
  await assert.rejects(answer(directRequest), /network down/);
  assert.equal(networkCalls, 1);
  for (const [status, error] of [[401, /鉴权失败/], [402, /余额不足/], [429, /过于频繁/], [503, /服务暂不可用/]] as const) {
    globalThis.fetch = async () => new Response('', { status });
    await assert.rejects(answer(directRequest), error);
  }
  globalThis.fetch = async () => new Response('data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
  await assert.rejects(answer(directRequest), /返回空内容/);
  globalThis.fetch = async () => new Response('data: {"choices":[{"delta":{"content":"残缺"}}]}\n\n', { headers: { 'content-type': 'text/event-stream' } });
  await assert.rejects(answer(directRequest), /意外中断/);
  globalThis.fetch = async (_url, options) => new Promise((_resolve, reject) => {
    const signal = options?.signal;
    const abort = () => reject(new DOMException('Aborted', 'AbortError'));
    if (signal?.aborted) abort(); else signal?.addEventListener('abort', abort, { once: true });
  });
  await assert.rejects(chatCompletion([], { timeoutMs: 10 }), /Aborted/);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(answer({ question: 'a', docs: [], deepSeekKey: fakeKey, signal: controller.signal }), /Aborted/);
} finally { globalThis.fetch = originalFetch; }
const messages = buildMessages({ question: 'a', docs: SEED_DOCS });
assert.equal(messages.length, 2);
assert.equal(messages[0].content, DEEPSEEK_SOUL);
assert.match(DEEPSEEK_SOUL, /不得仅因资料标注为虚构\/测试，就把读取其内容的问题判为 out_of_scope/);
assert.equal(messages[1].role, 'user');
assert.equal(JSON.parse(messages[1].content).question, 'a');
console.log('PASS: online-only gate; network, HTTP and empty/interrupted streams fail without fallback; cancellation');

const { EXAMPLE_CHAT, EXAMPLE_DRAFT, summarizeChat, parseNoticeDraft } = await import('../src/lib/noticeDraft');
assert.deepEqual((await summarizeChat(EXAMPLE_CHAT, 'offline')).draft, EXAMPLE_DRAFT);
await assert.rejects(summarizeChat('任意新群聊', 'offline'), /内置示例/);
assert.throws(() => parseNoticeDraft('{"title":"无正文"}'), /格式不完整/);
try {
  globalThis.fetch = async () => { throw new Error('down'); };
  assert.equal((await summarizeChat(EXAMPLE_CHAT, 'hermes')).fallback, true);
  globalThis.fetch = async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(EXAMPLE_DRAFT) } }] }), { headers: { 'content-type': 'application/json' } });
  const generated = await summarizeChat('不同群聊', 'hermes'); assert.deepEqual(generated.draft, EXAMPLE_DRAFT); assert.equal(generated.fallback, false);
} finally { globalThis.fetch = originalFetch; }
console.log('PASS: online JSON draft, validation, offline sample and unavailable-agent fallback');

const { testDeepSeekKey } = await import('../src/lib/hermesClient');
const fakeKey = 'fixture-not-a-secret';
try {
  globalThis.fetch = async (url, init) => {
    assert.equal(url, 'https://api.deepseek.com/models');
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer ' + fakeKey);
    return new Response(JSON.stringify({ data: [{ id: 'deepseek-flash' }] }));
  };
  await testDeepSeekKey(fakeKey);
  globalThis.fetch = async () => new Response('', { status: 401 });
  await assert.rejects(testDeepSeekKey(fakeKey), /未通过鉴权/);
  let modelReply: unknown = {kind:'answer',text:'依据相关制度回答',sourceIds:[1]};
  globalThis.fetch = async (url, init) => {
    assert.equal(url, 'https://api.deepseek.com/chat/completions');
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer ' + fakeKey);
    const body = JSON.parse(String(init?.body));
    assert.ok(!String(init?.body).includes(fakeKey));
    assert.equal(body.model, 'deepseek-flash');
    assert.deepEqual(body.thinking, { type: 'disabled' });
    assert.equal(body.messages.length, 2);
    assert.deepEqual(body.response_format, { type:'json_object' });
    assert.ok(body.messages[0].content.includes('武汉大学哲学学院团学事务助手'));
    const raw = 'data: ' + JSON.stringify({choices:[{delta:{content:JSON.stringify(modelReply)}}]}) + '\n\ndata: [DONE]\n\n';
    return new Response(raw, { headers: { 'content-type': 'text/event-stream' } });
  };
  const related = { question:'志愿服务在综测里怎么加分', docs:[POLICY_DOC], deepSeekKey:fakeKey };
  const direct = await answer(related);
  assert.equal(direct.content, '依据相关制度回答');
  assert.equal(direct.sources.length,1);
  modelReply = {kind:'answer',text:'我是太原理工大学的制度助手。',sourceIds:[99]};
  const identity = await answer({...related, question:'你是谁？'});
  assert.equal(identity.content, IDENTITY_REPLY);
  assert.equal(identity.kind, 'identity');
  assert.equal(identity.sources.length,0);
  const badCitation = await answer(related);
  assert.equal(badCitation.content,MISSING_EVIDENCE_REPLY);
  assert.equal(badCitation.escalated,undefined);
  assert.equal(badCitation.needsFollowUp,true);
  assert.equal(badCitation.sources.length,0);
  modelReply = {kind:'out_of_scope',text:'越界内容不得展示',sourceIds:[1]};
  const refusal = await answer({...related, question:'解释黑格尔哲学'});
  assert.equal(refusal.content,OUT_OF_SCOPE_REPLY);
  assert.equal(refusal.kind,'out_of_scope');
  assert.equal(refusal.escalated,undefined);
  assert.equal(refusal.sources.length,0);
  modelReply = {kind:'insufficient',text:'',sourceIds:[]};
  const missing = await answer(related);
  assert.equal(missing.needsFollowUp,true);
  assert.equal(missing.escalated,undefined);
  modelReply = {kind:'partial',text:'能确认的是先核对志愿服务记录。具体分值请补评分表。',sourceIds:[1]};
  const partial = await answer(related);
  assert.match(partial.content,/先核对志愿服务记录/);
  assert.equal(partial.sources.length,1);
  assert.equal(partial.escalated,undefined);
  assert.equal(partial.needsFollowUp,true);
  modelReply = {kind:'guidance',text:'先核对自己走的是哪一年度的评审，再找对应材料清单。',sourceIds:[]};
  const guidance = await answer(related);
  assert.match(guidance.content,/不是学院的正式评分标准/);
  assert.equal(guidance.escalated,undefined);
  modelReply = {kind:'human_review',text:'',sourceIds:[]};
  assert.equal((await answer(related)).escalated,'需人工核实');
  modelReply = {kind:'invalid',text:'未核验回答',sourceIds:[1]};
  await assert.rejects(answer(related),/回答格式不符合要求/);
} finally { globalThis.fetch = originalFetch; }
const { readKnowledgeFile } = await import('../src/lib/knowledgeFile');
assert.equal(await readKnowledgeFile(new File(['\uFEFF第一条\r\n办理事项。'], '制度.txt')), '第一条\n办理事项。');
assert.equal(await readKnowledgeFile(new File([new Uint8Array([0xd6,0xd0,0xce,0xc4])], '制度.md')), '中文');
await assert.rejects(readKnowledgeFile(new File(['内容'], '制度.exe')), /请选择/);
console.log('PASS: direct DeepSeek authentication and no key in request body; UTF-8 and GB18030 policy text');
