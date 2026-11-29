import { useEffect, useRef, useState } from 'react';
import Actions from '@ant-design/x/es/actions';
import Bubble from '@ant-design/x/es/bubble';
import Sender from '@ant-design/x/es/sender';
import Sources from '@ant-design/x/es/sources';
import Welcome from '@ant-design/x/es/welcome';
import { Alert, App, Avatar, Button, Modal, Space, Tag, Typography } from 'antd';
import { LikeOutlined, DislikeOutlined, CopyOutlined, CustomerServiceOutlined, RobotOutlined, UserOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { useStore } from '../../store';
import { answer, RECOMMENDED } from '../../lib/answerEngine';
import { DeepSeekRequestError, testDeepSeekConnection } from '../../lib/hermesClient';
import type { ChatMessage } from '../../types';

const EMPTY: ChatMessage[] = [];
export default function Chat() {
  const student = useStore((s) => s.currentUser)!;
  const chats = useStore((s) => s.chats[student.id] ?? EMPTY);
  const [showQuestions, setShowQuestions] = useState(false);
  const [deepSeekReady, setDeepSeekReady] = useState(false);
  const [connectionOpen, setConnectionOpen] = useState(false);
  const [connectionChecking, setConnectionChecking] = useState(false);
  const [connectionError, setConnectionError] = useState('');
  const [requesting, setRequesting] = useState(false);
  const [pendingQuestion, setPendingQuestion] = useState<ChatMessage | null>(null);
  const [requestError, setRequestError] = useState('');
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const [value, setValue] = useState('');
  const busy = useRef(false);
  const end = useRef<HTMLDivElement>(null);
  const { message } = App.useApp();
  const navigate = useNavigate();
  const openConnectionSettings = () => { setConnectionError(''); setConnectionOpen(true); };
  const connectDeepSeek = async () => {
    if (connectionChecking) return;
    setConnectionError(''); setConnectionChecking(true);
    try {
      await testDeepSeekConnection();
      setDeepSeekReady(true); setConnectionOpen(false); setRequestError('');
      message.success('DeepSeek 服务连接成功');
    } catch (error) {
      setDeepSeekReady(false);
      setConnectionError(error instanceof Error ? error.message : 'DeepSeek 连接失败');
    } finally { setConnectionChecking(false); }
  };
  const scrollToBottom = () => requestAnimationFrame(() => {
    const body = end.current?.closest('.student-body');
    if (body) body.scrollTop = body.scrollHeight;
  });
  useEffect(() => { scrollToBottom(); }, [chats.length]);

  const send = async (input: string) => {
    const question = input.trim();
    if (!question || busy.current) return;
    if (!deepSeekReady) { openConnectionSettings(); return; }
    busy.current = true;
    const active = new AbortController();
    controller.current = active;
    setValue(''); setShowQuestions(false);
    setRequestError(''); setRequesting(true);
    setPendingQuestion({ id: 'pending', role: 'user', content: question, createdAt: Date.now() });
    scrollToBottom();
    try {
      const reply = await answer({ question, docs: useStore.getState().docs, signal: active.signal, previousQuestion: [...chats].reverse().find((entry) => entry.role === 'user')?.content });
      if (active.signal.aborted) return;
      try { useStore.getState().finishAnswer(student, question, reply); }
      catch { message.warning('已收到 DeepSeek 回答，但浏览器未能保存历史记录。'); }
    } catch (error) {
      if (!active.signal.aborted) {
        if (error instanceof DeepSeekRequestError && (error.status === 401 || error.status === 403)) setDeepSeekReady(false);
        const detail = error instanceof Error && error.message.startsWith('DeepSeek') ? error.message : 'DeepSeek 连接中断，请检查网络后重试。';
        setRequestError(detail);
      }
      setValue((previous) => previous || question);
    } finally {
      controller.current = null; busy.current = false; setPendingQuestion(null);
      setRequesting(false);
    }
  };
  const act = (key: string, item: ChatMessage, index: number) => {
    const store = useStore.getState();
    if (key === 'up' || key === 'down') store.feedback(student.id, item.id, key);
    if (key === 'copy') void navigator.clipboard.writeText(item.content).then(() => message.success('已复制'), () => message.error('复制失败，请选择回答文本复制'));
    if (key === 'human') store.escalateMessage(student, item.id, chats.slice(0, index).reverse().find((entry) => entry.role === 'user')?.content ?? '学生申请人工');
  };
  return (
    <div className="chat-page">
      <div className="student-heading"><div className="student-brand"><Typography.Title level={4}>团学问答</Typography.Title>
        <Typography.Text type="secondary">{student.name}，有问题随时问</Typography.Text></div><Space size={4} wrap><Tag color={deepSeekReady ? 'green' : 'default'}>{deepSeekReady ? 'DeepSeek 已连接' : '未连接模型'}</Tag>
          <Button size="small" disabled={requesting} onClick={openConnectionSettings}>{deepSeekReady ? '检查连接' : '连接 DeepSeek'}</Button></Space></div>
      <Modal title="DeepSeek 服务连接" open={connectionOpen} okText="检查连接" confirmLoading={connectionChecking}
        onOk={() => { void connectDeepSeek(); }}
        onCancel={() => { if (!connectionChecking) { setConnectionOpen(false); setConnectionError(''); } }}>
        <Typography.Paragraph type="secondary">DeepSeek API Key 由本机服务端从未跟踪的 .env.local 读取。此页面不会接收或保存密钥；问题和相关制度片段会发送给 DeepSeek。</Typography.Paragraph>
        {connectionError ? <Alert style={{ marginTop: 8 }} type="error" showIcon title={connectionError} /> : null}
      </Modal>
      {!deepSeekReady ? <Alert showIcon type="info" title="请先连接 DeepSeek 服务"
        description="未连接时不会生成回答。" /> : null}
      {requestError ? <Alert showIcon type="error" title="本次问答未完成" description={requestError} /> : null}
      {chats.length ? <Button className="faq-toggle" onClick={() => setShowQuestions((value) => !value)}>常见问题</Button> : null}
      {!chats.length ? <Welcome icon={<RobotOutlined />} title="欢迎使用武汉大学哲学学院团学事务助手" description="回答仅依据管理端已上传的资料，并展示可核对的引用；资料不足时会说明。" /> : null}
      {(!chats.length || showQuestions) ? <div className="question-groups">
        {RECOMMENDED.map((group) => <div key={group.category} className="question-group"><small>{group.category}</small><div className="question-tags">
          {group.questions.map((question) => <Button key={question} size="small" disabled={requesting || !deepSeekReady} onClick={() => { void send(question); }}>{question}</Button>)}
        </div></div>)}
      </div> : null}
      <Bubble.List autoScroll={false} className="chat-bubbles" items={(pendingQuestion ? [...chats, pendingQuestion] : chats).map((item, index) => ({
        key: item.id, role: item.role === 'user' ? 'user' : 'ai', content: <div className="chat-message-text">{item.content}</div>,
        placement: item.role === 'user' ? 'end' : 'start',
        avatar: <Avatar size="small" style={{ background: item.role === 'user' ? '#777' : '#C8102E' }} icon={item.role === 'user' ? <UserOutlined /> : <RobotOutlined />} />,
        styles: { content: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } },
        footer: item.role === 'assistant' ? <div className="answer-footer">
          {item.sources?.length ? <Sources title="参考资料（点击展开）" defaultExpanded={false}>
            {item.sources.map((source, i) => <div className="source-excerpt" key={`${source.docId}-${i}`}>
              <Typography.Text strong>{source.title}</Typography.Text>
              <Typography.Paragraph>{source.snippet}</Typography.Paragraph>
            </div>)}
          </Sources> : null}
          <Actions items={[
            { key: 'up', label: '有帮助', icon: <LikeOutlined style={{ color: item.feedback === 'up' ? '#C8102E' : undefined }} /> },
            { key: 'down', label: '待改进', icon: <DislikeOutlined style={{ color: item.feedback === 'down' ? '#C8102E' : undefined }} /> },
            { key: 'copy', label: '复制', icon: <CopyOutlined /> },
            ...(item.ticketId || item.kind ? [] : [{ key: 'human', label: '转人工', icon: <CustomerServiceOutlined /> }]),
          ].map((action) => ({ ...action, actionRender: <Button type="text" size="small" aria-label={action.label}
            onClick={() => act(action.key, item, index)}>{action.icon}{action.label}</Button> }))} />
          {item.ticketId ? <Alert type={item.escalated === '疑似紧急' ? 'error' : 'info'} showIcon title="已生成咨询记录"
            description={<><span>原因：{item.escalated}。记录保存在当前浏览器，未直接发给老师。</span><Button type="link" onClick={() => navigate('/student/tickets')}>查看我的咨询</Button></>} /> : null}
        </div> : undefined,
      }))} />
      {requesting ? <div aria-live="polite" className="stream-reply">
        <div style={{ whiteSpace: 'pre-wrap' }}>正在等待 DeepSeek 核对问题与制度资料…</div>
      </div> : null}
      <div ref={end} />
      <div className="chat-sender"><Sender value={value} onChange={setValue} placeholder={deepSeekReady ? '请输入团学事务问题…' : '连接 DeepSeek 后可提问'} disabled={!deepSeekReady} loading={requesting}
        onSubmit={(text) => { void send(text); }} onCancel={() => { controller.current?.abort(); }} />
        <div className="demo-caption">依据学院已发布的通知与制度作答 · 个人事项请老师核实</div></div>
    </div>
  );
}
