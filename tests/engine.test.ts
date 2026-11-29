import assert from 'node:assert/strict';
import { buildMessages, RECOMMENDED } from '../src/lib/answerEngine';
import { retrieve, splitDoc } from '../src/lib/retrieval';
import { SEED_DOCS, SEED_NOTICES, SEED_QALOGS } from '../src/data/seed';

assert.equal(splitDoc(SEED_DOCS[0]).length, 8);
assert.ok(retrieve('志愿服务在综测里怎么加分', SEED_DOCS, 2).length <= 2);
const custom = [{ ...SEED_DOCS[0], id: 'changed', title: '武汉大学哲学学院综合素质测评实施细则（2022修订版）', source: 'upload' as const, content: '第二条 志愿服务每满10小时加1分。' }];
const configured = { question: '志愿服务在综测里怎么加分' };
const seedOnly = JSON.parse(buildMessages({ ...configured, docs: SEED_DOCS })[1].content);
assert.equal(seedOnly.references.length, 0);
assert.ok(buildMessages({ ...configured, docs: [] })[0].content.includes('不得从“某期限后不允许办理”反推出'));
assert.ok(buildMessages({ ...configured, docs: custom })[1].content.includes('10小时'));
assert.ok(!buildMessages({ ...configured, docs: custom })[1].content.includes('4小时'));
assert.ok(!buildMessages({ ...configured, docs: [] })[1].content.includes('10小时'));
const nonPolicyDocs = [
  { ...custom[0], id: 'notice-only', source: 'notice' as const },
  { ...custom[0], id: 'ticket-only', source: 'ticket' as const },
];
assert.equal(JSON.parse(buildMessages({ ...configured, docs: nonPolicyDocs })[1].content).references.length, 0);
const mixedReferences = JSON.parse(buildMessages({ ...configured, docs: [...SEED_DOCS, ...custom] })[1].content).references;
assert.equal(mixedReferences.length, 1);
assert.equal(mixedReferences[0].title, custom[0].title);
assert.ok(!mixedReferences[0].sample);
assert.ok(mixedReferences[0].excerpt.includes(custom[0].content));
const wholePolicy = { ...custom[0], content: '第一条 测评流程。'.repeat(1700) + '\n第二十七条 文末规则不漏。' };
const genericQuestion = { question: '公示结束后还能补交材料吗？', docs: [wholePolicy] };
const wholeContext = JSON.parse(buildMessages(genericQuestion)[1].content).references;
assert.ok(wholeContext.length > 10, 'full-text mode must not apply the retrieval result cap');
assert.ok(wholeContext.some((item: {excerpt:string}) => item.excerpt.includes('第二十七条 文末规则不漏。')));
console.log('PASS: segmentation, dynamically uploaded facts in model context, and prompt separation');

const { ticketDocument, dashboardMetrics } = await import('../src/lib/admin');
const ticket = { id: 'roundtrip', studentId: 'stu001', studentName: '张同学', question: '食堂几点开门',
  category: '其他' as const, reason: 'AI无法解答' as const, status: '已回复' as const,
  repliedBy: '王老师', reply: '演示食堂每日早上七点开门，具体以现场通知为准。', createdAt: Date.now() };
const saved = ticketDocument(ticket);
assert.equal(saved.content, `问：${ticket.question}\n答：${ticket.reply}`);
assert.equal(saved.category, ticket.category);
assert.equal(saved.source, 'ticket');
assert.ok(!buildMessages({ ...configured, question: ticket.question, docs: [...SEED_DOCS, saved] })[1].content.includes(ticket.reply));
const now = new Date(2026, 9, 16, 12).getTime();
const metrics = dashboardMetrics([
  { id: 'today', studentId: 'stu001', question: 'a', category: '其他', resolvedByAI: true, createdAt: now },
  { id: 'yesterday', studentId: 'stu001', question: 'b', category: '其他', resolvedByAI: false, createdAt: now - 86400000 },
  { id: 'old', studentId: 'stu001', question: 'c', category: '其他', resolvedByAI: false, createdAt: now - 8 * 86400000 },
], [{ ...ticket, status: '待处理' }], [
  { id: 'n1', title: '全体', content: 'a', type: '通知', audience: '全体学生', publisher: '王老师', createdAt: now, readBy: ['stu001', 'unknown'] },
  { id: 'n2', title: '干部', content: 'b', type: '通知', audience: '学生会干部', publisher: '王老师', createdAt: now, readBy: ['stu001'] },
], now);
assert.equal(metrics.today, 1); assert.equal(metrics.aiRate, 50); assert.equal(metrics.pending, 1); assert.equal(metrics.readRate, 75);
console.log('PASS: ticket replies excluded from policy context; dashboard time windows and audience read ratios');

const { readFileSync } = await import('node:fs');
for (const doc of SEED_DOCS) {
  const reference = new URL(`../hermes/skills/tuanxue-assistant/references/${doc.id}.md`, import.meta.url);
  assert.equal(readFileSync(reference, 'utf8'), doc.content, `Hermes reference drift: ${doc.id}`);
}
console.log('PASS: 5 Hermes reference files exactly match frontend seed text');

assert.equal(SEED_QALOGS.length, 40);
for (const [question, count] of [['志愿服务在综测里怎么加分', 6], ['奖学金什么时候发', 5], ['第二课堂学分要修多少', 4], ['毕业了团关系怎么转', 4], ['一等奖学金有什么要求', 3]] as const) {
  assert.equal(SEED_QALOGS.filter((log) => log.question === question).length, count);
}
assert.ok(dashboardMetrics(SEED_QALOGS, [], SEED_NOTICES).readRate > 0);
assert.deepEqual(SEED_NOTICES.find((notice) => notice.pinned)?.readBy, []);
console.log('PASS: repeated seed frequencies and initial notification read rate');

const { DEMO_NOTICE_CONTENT, DEMO_NOTICE_TITLE, noticeDocument } = await import('../src/data/demoNotice');
const notice = { id: 'live-demo', title: DEMO_NOTICE_TITLE, content: DEMO_NOTICE_CONTENT, type: '通知' as const, audience: '全体学生' as const, publisher: '王老师', createdAt: Date.now(), readBy: [] };
const noticeDoc = noticeDocument(notice);
assert.equal(noticeDoc.source, 'notice'); assert.equal(noticeDoc.content, DEMO_NOTICE_CONTENT);
assert.ok(!SEED_DOCS.some((doc) => doc.title === DEMO_NOTICE_TITLE));
assert.ok(!SEED_NOTICES.some((item) => item.title === DEMO_NOTICE_TITLE));
const target = { ...configured, question:'评审PPT什么时候交' };
const unpublished = buildMessages({ ...target, docs: SEED_DOCS })[1].content;
assert.ok(!JSON.parse(unpublished).references.some((ref: {title: string}) => ref.title === DEMO_NOTICE_TITLE));
const published = buildMessages({ ...target, docs: [...SEED_DOCS, noticeDoc] })[1].content;
assert.ok(JSON.parse(published).references.some((ref: {title: string}) => ref.title === DEMO_NOTICE_TITLE));
assert.ok(published.includes('10月18日12:00'));
assert.equal(RECOMMENDED[0].category, '赛事通知');
assert.ok(RECOMMENDED[0].questions.includes(target.question));
console.log('PASS: published notification enters online model context; no pre-publication attribution');

const scholarship = { ...SEED_DOCS[0], id:'scholarship-fixture', title:'国家奖学金评审细则（测试用文档）', source:'upload' as const, category:'奖助申请' as const,
  content:'第四条 资格审查。\n\n第五条 评审环节。\n\n（一）核验证明是否对应申报事项。\n' + '这是测试用的长条文。'.repeat(180) +
    '\n（二）临近条文尾部的测试核验指标。\n\n第六条 结果反馈。' };
const q = { ...configured, question:'国奖材料怎么评？', docs:[...SEED_DOCS,scholarship] };
const lookup = JSON.parse(buildMessages(q)[1].content);
assert.ok(lookup.references.length >= 2);
assert.ok(lookup.references.every((item: {title: string, sample: boolean}) => item.title === scholarship.title && !item.sample));
assert.ok(lookup.references.some((item: {excerpt: string}) => item.excerpt.includes('临近条文尾部的测试核验指标')));
const followUp=JSON.parse(buildMessages({ ...q, question:'那具体要准备哪些材料？', previousQuestion:q.question })[1].content);
assert.equal(followUp.previousQuestion,q.question);
assert.ok(followUp.references.some((item: {title: string})=>item.title===scholarship.title));
console.log('PASS: 国奖 abbreviation, uploaded policy wins, later clause materials preserved, explicit follow-up retains the topic');
