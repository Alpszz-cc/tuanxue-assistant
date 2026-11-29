export const FILE_TYPES = '.txt,.md,.docx,.pdf';
const MAX_BYTES = 15 * 1024 * 1024;
export const MAX_KNOWLEDGE_CHARS = 100_000;

export async function readKnowledgeFile(file: File): Promise<string> {
  const extension = file.name.split('.').pop()?.toLowerCase();
  if (!file.size) throw new Error('文件为空');
  if (file.size > MAX_BYTES) throw new Error('文件过大，请拆分成不超过 15 MB 的文件');
  let content: string;
  if (extension === 'txt' || extension === 'md') {
    const bytes = await file.arrayBuffer();
    try { content = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch {
      try { content = new TextDecoder('gb18030', { fatal: true }).decode(bytes); }
      catch { throw new Error('文本编码无法识别，请另存为 UTF-8 后上传'); }
    }
  } else if (extension === 'docx') {
    const { extractRawText } = await import('mammoth');
    content = (await extractRawText({ arrayBuffer: await file.arrayBuffer() })).value;
  } else if (extension === 'pdf') {
    const [{ getDocument, GlobalWorkerOptions }, { default: workerUrl }] = await Promise.all([
      import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
    ]);
    GlobalWorkerOptions.workerSrc = workerUrl;
    const task = getDocument({ data: new Uint8Array(await file.arrayBuffer()), stopAtErrors: true });
    try {
      const pdf = await task.promise;
      if (pdf.numPages > 200) throw new Error('PDF 超过 200 页，请拆分后上传');
      const pages: string[] = [];
      let chars = 0;
      for (let n = 1; n <= pdf.numPages; n++) {
        const page = await pdf.getPage(n);
        const { items } = await page.getTextContent();
        const text = items.map((item) => 'str' in item ? item.str + (item.hasEOL ? '\n' : '') : '').join('');
        chars += text.length;
        if (chars > MAX_KNOWLEDGE_CHARS) throw new Error('正文超过 10 万字，请拆分后上传');
        pages.push(text.trim());
        page.cleanup();
      }
      content = pages.filter(Boolean).join('\n\n');
    } finally { await task.destroy(); }
    if (!content.trim()) throw new Error('PDF 没有可提取的文字。扫描件请先做文字识别，或另附 TXT');
  } else throw new Error('请选择 TXT、MD、DOCX 或有文字层的 PDF');
  content = content.replace(/\r\n?/g, '\n').trim();
  if (!content) throw new Error('文档没有可读取的文字');
  if (content.length > MAX_KNOWLEDGE_CHARS) throw new Error('正文超过 10 万字，请拆分后上传');
  return content;
}
