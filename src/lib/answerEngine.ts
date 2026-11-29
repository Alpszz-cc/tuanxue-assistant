import type { Category, ChatMessage, EscalateReason, KbDoc } from '../types';
import { chatCompletion } from './hermesClient';
import type { ModelMessage } from './hermesClient';
import { DEEPSEEK_SOUL, IDENTITY_REPLY, OUT_OF_SCOPE_REPLY, MISSING_EVIDENCE_REPLY, HUMAN_REVIEW_REPLY } from './deepseek-soul';
import { categoryOf, documentSegments, normalize, retrieve } from './retrieval';

export interface AnswerRequest {
  question: string;
  docs: KbDoc[];
  signal?: AbortSignal;
  previousQuestion?: string;
}
export interface AnswerResult {
  content: string;
  sources: NonNullable<ChatMessage['sources']>;
  category: Category;
  escalated?: EscalateReason;
  needsFollowUp?: boolean;
  kind?: 'identity' | 'out_of_scope';
}
export const RECOMMENDED = [
  { category: '赛事通知', questions: ['评审PPT什么时候交', '没有入围立项怎么办'] },
  { category: '综测评奖', questions: ['志愿服务在综测里怎么加分', '学生工作在综测里怎么加分'] },
  { category: '奖助申请', questions: ['一等奖学金有什么要求', '家庭经济困难认定需要哪些材料'] },
  { category: '团务转接', questions: ['毕业了团关系怎么转', '团组织关系转接审核要多久'] },
];
type ReferenceHit = ReturnType<typeof retrieve>[number];
const pureIdentity = /^(?:(?:你好|您好)[，,！! ]*)?(?:请(?:问|先)?[，, ]*)?(?:你是谁|你是什么助手|你是什么|你叫(?:什么(?:名字)?|啥(?:名字)?)|你能(?:帮我)?(?:做|回答)(?:什么|哪些问题)|自我介绍(?:一下)?|介绍一下你自己)[？?。！! ]*$/u;
const isFollowUp = /^(?:那(?:么|个|项)?|这个|这项|这种情况|刚才|上面|还有|具体(?:呢|怎么)|材料(?:呢|怎么))/u;
function searchQuestion(request: AnswerRequest) {
  return request.previousQuestion && isFollowUp.test(request.question.trim())
    ? request.previousQuestion.slice(0, 220) + ' ' + request.question
    : request.question;
}
function chunkText(text: string): string[] {
  // Chunk long clauses without silently omitting their later sub-items and tables.
  return Array.from({ length: Math.ceil(text.length / 1400) }, (_, i) => text.slice(i * 1400, (i + 1) * 1400));
}
function relevantHits(request: AnswerRequest): ReferenceHit[] {
  if (pureIdentity.test(request.question.trim())) return [];
  const question = searchQuestion(request);
  const normalized = normalize(question);
  // Uploaded files are policy evidence. Notices remain available for notice questions
  // only; demo notices and ticket-derived material cannot answer institutional rules.
  const isNoticeQuestion = /通知|赛事|比赛|活动|报名|立项|PPT|讲座|演出/u.test(request.question);
  const activeDocs = request.docs.filter((doc) => doc.source === 'upload' ||
    (doc.source === 'notice' && isNoticeQuestion));
  const totalLength = activeDocs.reduce((total, doc) => total + doc.content.length, 0);
  const picked: ReferenceHit[] = [];
  const seen = new Set<string>();
  const add = (hit: ReferenceHit) => {
    const hash = hit.docId + '\0' + hit.snippet;
    if (!seen.has(hash) && picked.length < 10) { seen.add(hash); picked.push(hit); }
  };
  // This MVP normally has one modest policy. Send all uploaded documents whole when
  // they fit, so every clause and dynamically uploaded test file is available.
  if (activeDocs.length && totalLength <= 20_000) {
    for (const doc of activeDocs) for (const text of chunkText(doc.content)) {
      picked.push({ docId: doc.id, title: doc.title, snippet: text, score: 1 });
    }
    return picked;
  }
  const ranked = retrieve(question, activeDocs, 20);
  const year = question.match(/20\d{2}(?=年|届|度|\D|$)/)?.[0];
  const focalTopic = normalized.match(/国家励志奖学金|国家奖学金|组织关系转接|综合素质测评/)?.[0];
  const exactDocs = focalTopic ? activeDocs.filter((doc) => normalize(doc.title).includes(focalTopic)) : [];
  const matchingYearDocs = year ? exactDocs.filter((doc) => doc.title.includes(year)) : [];
  const preferred = matchingYearDocs.length ? matchingYearDocs : year ? [] : exactDocs;
  const candidates = preferred
    .map((doc) => ({ doc, best: ranked.find((hit) => hit.docId === doc.id)?.score ?? 0 }))
    .sort((a,b) => b.best - a.best || b.doc.updatedAt-a.doc.updatedAt);
  if (candidates.length) {
    const doc = candidates[0].doc;
    const hits = ranked.filter((hit) => hit.docId === doc.id);
    const segments = documentSegments(doc);
    const best = hits[0]?.snippet;
    const central = segments.findIndex((segment) => segment.snippet === best);
    const evaluation = /评审|评分|评定|认定|核验|排序|计分|评选|评议|核查|复核/u;
    const selected = [...new Set([
      ...(central >= 0 ? [central] : []),
      ...segments.flatMap((segment,i)=> evaluation.test(segment.snippet + (segment.section ?? '')) ? [i] : []),
      ...(central >= 0 ? [central - 1, central + 1] : []),
    ])].filter((i) => i >= 0 && i < segments.length);
    for (const i of selected) for (const text of chunkText(segments[i].snippet)) {
      add({ docId: doc.id, title: doc.title, snippet: text, section: segments[i].section, score: 1 });
    }
    for (const hit of hits) for (const text of chunkText(hit.snippet)) add({ ...hit, snippet: text });
    // Do not mix fictional generic FAQs into a matched uploaded policy.
    if (picked.length) return picked;
  }
  // For other topics, retrieve the best matching excerpts; avoid cross-year assertions where a year was explicit.
  for (const hit of ranked.filter((hit) => hit.score >= 0.28).slice(0, 6)) {
    if (year && hit.title.match(/20\d{2}/) && !hit.title.includes(year)) continue;
    for (const text of chunkText(hit.snippet).slice(0, 2)) add({ ...hit, snippet: text });
  }
  return picked;
}
export function buildMessages(request: AnswerRequest, hits = relevantHits(request)): ModelMessage[] {
  const references = hits.map(({ title, section, snippet }, index) =>
    ({ id: index + 1, title, section, excerpt: snippet, sample: request.docs.find((doc) => doc.id === hits[index].docId)?.source === 'seed' }));
  const previousQuestion = searchQuestion(request) === request.question ? undefined : request.previousQuestion?.slice(0, 220);
  return [{ role: 'system', content: DEEPSEEK_SOUL },
    { role: 'user', content: JSON.stringify({ question: request.question, previousQuestion, references }) }];
}
const kinds = ['identity', 'out_of_scope', 'partial', 'guidance', 'insufficient', 'human_review', 'answer'] as const;
type ModelReply = { kind: typeof kinds[number]; text: string; sourceIds: number[] };
function decodeReply(raw: string): ModelReply {
  const error = () => new Error('DeepSeek 返回的回答格式不符合要求，请重试。');
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw error(); }
  if (!value || typeof value !== 'object') throw error();
  const { kind, text, sourceIds } = value as Partial<ModelReply>;
  if (!kind || !kinds.includes(kind) || typeof text !== 'string' ||
      !Array.isArray(sourceIds) || !sourceIds.every((id) => Number.isInteger(id) && id > 0)) throw error();
  return { kind, text: text.trim(), sourceIds };
}
export async function answer(request: AnswerRequest & { deepSeekKey: string }): Promise<AnswerResult> {
  const key = request.deepSeekKey?.trim();
  if (!key) throw new Error('请先连接 DeepSeek，再提问。');
  const hits = relevantHits(request);
  const raw = await chatCompletion(buildMessages(request, hits), { deepSeekKey: key, signal: request.signal, jsonOutput: true });
  const base = { category: categoryOf(request.question), sources: [] };
  const identity = { ...base, content: IDENTITY_REPLY, kind: 'identity' as const };
  if (pureIdentity.test(request.question.trim())) return identity;
  const reply = decodeReply(raw);
  if (reply.kind === 'identity') return identity;
  if (reply.kind === 'out_of_scope') return { ...base, content: OUT_OF_SCOPE_REPLY, kind: 'out_of_scope' };
  if (reply.kind === 'human_review') return { ...base, content: HUMAN_REVIEW_REPLY, escalated: '需人工核实' };
  const insufficient = { ...base, content: MISSING_EVIDENCE_REPLY, needsFollowUp: true };
  if (reply.kind === 'insufficient') return insufficient;
  if (!reply.text || reply.text.length > 850) throw new Error('DeepSeek 返回的回答不符合要求，请重试。');
  if (reply.kind === 'guidance') return { ...base, content: '以下是通用准备建议，不是学院的正式评分标准。\n\n' + reply.text, needsFollowUp: true };
  if (!hits.length || !reply.sourceIds.length || reply.sourceIds.some((id) => id > hits.length)) return insufficient;
  const sources = [...new Set(reply.sourceIds)].map((id) => hits[id - 1]).map(({ docId, title, snippet }) =>
    ({ docId, title, snippet }));
  return { ...base, content: reply.text, sources, needsFollowUp: reply.kind === 'partial' };
}
