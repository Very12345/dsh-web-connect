export const CHATGPT_EXTRACT = `(() => {
  const TICK = String.fromCharCode(96);
  const clean = (value) => String(value == null ? '' : value).replace(/\\u00a0/g, ' ').replace(/\\r/g, '');
  const indent = (text, prefix) => clean(text).split(String.fromCharCode(10)).map((line) => prefix + line).join(String.fromCharCode(10));

  function inline(node) {
    if (!node) return '';
    if (node.nodeType === 3) return clean(node.textContent);
    if (node.nodeType !== 1) return '';
    const tag = node.tagName.toLowerCase();
    if (tag === 'script' || tag === 'style' || tag === 'noscript' || tag === 'svg' || tag === 'button') return '';
    if (tag === 'br') return String.fromCharCode(10);
    if (tag === 'img') {
      const alt = clean(node.getAttribute('alt') || '');
      const src = node.getAttribute('src') || '';
      if (src && /^https?:/i.test(src) && src.length < 1200) return '![' + alt + '](' + src + ')';
      return alt ? '[图片：' + alt + ']' : '';
    }
    if (tag === 'code') return TICK + clean(node.textContent) + TICK;
    if (tag === 'strong' || tag === 'b') return '**' + inlineChildren(node) + '**';
    if (tag === 'em' || tag === 'i') return '*' + inlineChildren(node) + '*';
    if (tag === 'del' || tag === 's') return '~~' + inlineChildren(node) + '~~';
    if (tag === 'a') {
      const text = inlineChildren(node).trim() || clean(node.getAttribute('href') || '');
      const href = node.getAttribute('href') || '';
      return href ? '[' + text + '](' + href + ')' : text;
    }
    return inlineChildren(node);
  }

  function inlineChildren(node) {
    return [...node.childNodes].map((child) => inline(child)).join('');
  }

  function block(node) {
    if (!node) return '';
    if (node.nodeType === 3) return clean(node.textContent).trim();
    if (node.nodeType !== 1) return '';
    const tag = node.tagName.toLowerCase();
    if (tag === 'script' || tag === 'style' || tag === 'noscript' || tag === 'svg' || tag === 'button' || tag === 'input' || tag === 'textarea') return '';
    if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4' || tag === 'h5' || tag === 'h6') {
      return '#'.repeat(Number(tag.slice(1))) + ' ' + inlineChildren(node).trim();
    }
    if (tag === 'p') return inlineChildren(node).trim();
    if (tag === 'hr') return '---';
    if (tag === 'pre') {
      const code = node.querySelector('code');
      const raw = clean(node.innerText || node.textContent || '').replace(/^\\n+|\\n+$/g, '');
      const langMatch = String((code && code.className) || '').match(/(?:language|lang)-([a-zA-Z0-9_+-]+)/);
      const lang = langMatch ? langMatch[1] : '';
      const fence = TICK.repeat(3);
      return fence + lang + String.fromCharCode(10) + raw + String.fromCharCode(10) + fence;
    }
    if (tag === 'blockquote') {
      const inner = renderChildren(node);
      return indent(inner, '> ');
    }
    if (tag === 'ul' || tag === 'ol') {
      const ordered = tag === 'ol';
      const items = [...node.children].filter((child) => child.tagName && child.tagName.toLowerCase() === 'li');
      return items.map((li, index) => {
        const marker = ordered ? String(index + 1) + '. ' : '- ';
        const text = renderChildren(li) || inlineChildren(li).trim();
        const lines = clean(text).split(String.fromCharCode(10));
        return marker + lines[0] + lines.slice(1).map((line) => '  ' + line).join(String.fromCharCode(10));
      }).join(String.fromCharCode(10));
    }
    if (tag === 'table') {
      const rows = [...node.querySelectorAll('tr')].map((tr) => [...tr.children].map((cell) => inlineChildren(cell).replace(/\\s+/g, ' ').trim()));
      if (rows.length === 0) return '';
      const width = Math.max(...rows.map((row) => row.length), 1);
      const padded = rows.map((row) => [...row, ...Array(Math.max(0, width - row.length)).fill('')]);
      const line = (row) => '| ' + row.join(' | ') + ' |';
      return [line(padded[0]), '| ' + Array(width).fill('---').join(' | ') + ' |', ...padded.slice(1).map(line)].join(String.fromCharCode(10));
    }
    if (tag === 'div' || tag === 'section' || tag === 'article' || tag === 'main' || tag === 'figure' || tag === 'figcaption' || tag === 'details' || tag === 'summary') {
      return renderChildren(node);
    }
    return inline(node).trim();
  }

  function renderChildren(node) {
    const chunks = [];
    let inlineBuffer = '';
    const flush = () => { const value = inlineBuffer.trim(); if (value) chunks.push(value); inlineBuffer = ''; };
    for (const child of [...node.childNodes]) {
      if (child.nodeType === 3) { inlineBuffer += clean(child.textContent); continue; }
      if (child.nodeType !== 1) continue;
      const tag = child.tagName.toLowerCase();
      const isBlock = ['h1','h2','h3','h4','h5','h6','p','ul','ol','pre','blockquote','table','hr','div','section','article','main','figure','figcaption','details','summary'].includes(tag);
      if (isBlock) {
        flush();
        const value = block(child).trim();
        if (value) chunks.push(value);
      } else {
        inlineBuffer += inline(child);
      }
    }
    flush();
    return chunks.join(String.fromCharCode(10) + String.fromCharCode(10));
  }

  function collectAttachments(turn, userBubble) {
    const out = [];
    const seen = new Set();
    if (!turn) return out;
    for (const btn of turn.querySelectorAll('button[aria-label]')) {
      if (userBubble && !userBubble.contains(btn) && !(userBubble.compareDocumentPosition(btn) & Node.DOCUMENT_POSITION_PRECEDING)) continue;
      const label = clean(btn.getAttribute('aria-label')).trim();
      if (!label) continue;
      const img = btn.querySelector('img');
      if (img && (img.getBoundingClientRect().width > 20 || img.getBoundingClientRect().height > 20)) {
        const src = img.currentSrc || img.src || '';
        if (src) {
          const name = img.getAttribute('alt') || label;
          const key = 'image:' + label + ':' + src.slice(0, 100);
          if (!seen.has(key)) { seen.add(key); out.push({ type: 'image', name, src }); }
        }
        continue;
      }
      const cls = String(btn.className || '');
      if (/resource-card/i.test(cls)) {
        const key = 'file:' + label;
        if (!seen.has(key)) { seen.add(key); out.push({ type: 'file', name: label }); }
      }
    }
    return out;
  }

  const messages = [];
  const turns = [...document.querySelectorAll('[data-content-search-turn-key]')];
  for (const turn of turns) {
    const bubble = turn.querySelector('[data-user-message-bubble="true"]');
    if (bubble) {
      const text = clean(bubble.innerText || bubble.textContent || '').trim();
      const attachments = collectAttachments(turn, bubble).filter((item) => item.type === 'image' || item.type === 'file');
      if (text || attachments.length) messages.push({ role: 'user', text, attachments });
    }
    const assistantNodes = [...turn.querySelectorAll('[data-markdown-text-style="assistant-message"]')];
    for (const node of assistantNodes) {
      const text = renderChildren(node).trim();
      if (!text) continue;
      messages.push({ role: 'assistant', text, attachments: [] });
    }
  }

  if (messages.length === 0) {
    const nodes = [...document.querySelectorAll('[data-message-author-role]')];
    for (const el of nodes) {
      const role = el.getAttribute('data-message-author-role') || 'unknown';
      const text = clean(el.innerText || el.textContent || '').trim();
      const attachments = collectAttachments(el, role === 'user' ? el : null);
      if (text || attachments.length) messages.push({ role, text, attachments });
    }
  }

  const raw = (document.querySelector('main')?.innerText || document.body.innerText || '');
  if (messages.length === 0) {
    const start = raw.indexOf('You said:');
    const end = raw.lastIndexOf('ChatGPT can make mistakes');
    const transcript = start >= 0 ? raw.slice(start, end > start ? end : undefined) : raw;
    const parts = transcript.split(/(You said:|ChatGPT said:)/);
    for (let i = 1; i < parts.length; i += 2) {
      const role = parts[i].startsWith('You') ? 'user' : 'assistant';
      const value = clean(parts[i + 1] || '').trim();
      if (value) messages.push({ role, text: value, attachments: [] });
    }
  }

  const sep = String.fromCharCode(10) + String.fromCharCode(10);
  let text = messages.map((m) => (m.role + ': ' + m.text)).join(sep);
  if (!text) text = raw.trim();
  return { title: document.title, url: location.href, messages, text: text.slice(0, 60000) };
})()`


export const DEEPSEEK_EXTRACT = `(() => {
  const TICK = String.fromCharCode(96);
  const LF = String.fromCharCode(10);
  const clean = (value) => String(value == null ? '' : value).replace(/\\u00a0/g, ' ').replace(/\\r/g, '');
  const indent = (text, prefix) => clean(text).split(LF).map((line) => prefix + line).join(LF);

  function inline(node) {
    if (!node) return '';
    if (node.nodeType === 3) return clean(node.textContent);
    if (node.nodeType !== 1) return '';
    const tag = node.tagName.toLowerCase();
    if (['script','style','noscript','svg','button'].includes(tag)) return '';
    if (tag === 'br') return LF;
    if (tag === 'img') {
      const alt = clean(node.getAttribute('alt') || '');
      const src = node.getAttribute('src') || '';
      if (src && /^https?:/i.test(src) && src.length < 1200) return '![' + alt + '](' + src + ')';
      return alt ? '[图片：' + alt + ']' : '';
    }
    if (tag === 'code') return TICK + clean(node.textContent) + TICK;
    if (tag === 'strong' || tag === 'b') return '**' + inlineChildren(node) + '**';
    if (tag === 'em' || tag === 'i') return '*' + inlineChildren(node) + '*';
    if (tag === 'del' || tag === 's') return '~~' + inlineChildren(node) + '~~';
    if (tag === 'a') {
      const text = inlineChildren(node).trim() || clean(node.getAttribute('href') || '');
      const href = node.getAttribute('href') || '';
      return href ? '[' + text + '](' + href + ')' : text;
    }
    return inlineChildren(node);
  }
  function inlineChildren(node) { return [...node.childNodes].map((child) => inline(child)).join(''); }

  function block(node) {
    if (!node) return '';
    if (node.nodeType === 3) return clean(node.textContent).trim();
    if (node.nodeType !== 1) return '';
    const tag = node.tagName.toLowerCase();
    if (['script','style','noscript','svg','button','input','textarea'].includes(tag)) return '';
    if (/^h[1-6]$/.test(tag)) return '#'.repeat(Number(tag.slice(1))) + ' ' + inlineChildren(node).trim();
    if (tag === 'p') return inlineChildren(node).trim();
    if (tag === 'hr') return '---';
    if (tag === 'pre') {
      const code = node.querySelector('code');
      const raw = clean(node.innerText || node.textContent || '').replace(/^\\n+|\\n+$/g, '');
      const match = String((code && code.className) || '').match(/(?:language|lang)-([a-zA-Z0-9_+-]+)/);
      const fence = TICK.repeat(3);
      return fence + (match ? match[1] : '') + LF + raw + LF + fence;
    }
    if (tag === 'div' && /md-code-block/.test(String(node.className || ''))) {
      const pre = node.querySelector('pre');
      if (!pre) return '';
      const raw = clean(pre.innerText || pre.textContent || '').replace(/^\\n+|\\n+$/g, '');
      const langNode = node.querySelector('.md-code-block-banner span');
      const lang = clean(langNode ? langNode.textContent : '').trim().split(/\\s+/)[0].replace(/[^a-zA-Z0-9_+-]/g, '');
      const fence = TICK.repeat(3);
      return fence + lang + LF + raw + LF + fence;
    }
    if (tag === 'div' && /md-code-block-banner/.test(String(node.className || ''))) return '';
    if (tag === 'blockquote') return indent(renderChildren(node), '> ');
    if (tag === 'ul' || tag === 'ol') {
      const ordered = tag === 'ol';
      const items = [...node.children].filter((child) => child.tagName && child.tagName.toLowerCase() === 'li');
      return items.map((li, index) => {
        const marker = ordered ? String(index + 1) + '. ' : '- ';
        const text = (renderChildren(li) || inlineChildren(li).trim());
        const lines = clean(text).split(LF);
        return marker + lines[0] + lines.slice(1).map((line) => '  ' + line).join(LF);
      }).join(LF);
    }
    if (tag === 'table') {
      const rows = [...node.querySelectorAll('tr')].map((tr) => [...tr.children].map((cell) => inlineChildren(cell).replace(/\\s+/g, ' ').trim()));
      if (!rows.length) return '';
      const width = Math.max(...rows.map((row) => row.length), 1);
      const padded = rows.map((row) => [...row, ...Array(Math.max(0, width - row.length)).fill('')]);
      const line = (row) => '| ' + row.join(' | ') + ' |';
      return [line(padded[0]), '| ' + Array(width).fill('---').join(' | ') + ' |', ...padded.slice(1).map(line)].join(LF);
    }
    if (['div','section','article','main','figure','figcaption','details','summary'].includes(tag)) return renderChildren(node);
    return inline(node).trim();
  }

  function renderChildren(node) {
    const chunks = [];
    let buffer = '';
    const flush = () => { const value = buffer.trim(); if (value) chunks.push(value); buffer = ''; };
    for (const child of [...node.childNodes]) {
      if (child.nodeType === 3) { buffer += clean(child.textContent); continue; }
      if (child.nodeType !== 1) continue;
      const tag = child.tagName.toLowerCase();
      if (['h1','h2','h3','h4','h5','h6','p','ul','ol','pre','blockquote','table','hr','div','section','article','main','figure','figcaption','details','summary'].includes(tag)) {
        flush();
        const value = block(child).trim();
        if (value) chunks.push(value);
      } else buffer += inline(child);
    }
    flush();
    return chunks.join(LF + LF);
  }

  function collectImages(root) {
    const out = [];
    const seen = new Set();
    for (const img of root.querySelectorAll('img')) {
      const r = img.getBoundingClientRect();
      if (r.width < 30 || r.height < 30) continue;
      const src = img.currentSrc || img.src || '';
      if (!src || src.startsWith('data:image/svg')) continue;
      const key = src.slice(0, 160) + '|' + (img.getAttribute('alt') || '');
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ type: 'image', name: img.getAttribute('alt') || 'deepseek-image.png', src });
    }
    return out;
  }

  const list = [...document.querySelectorAll('.ds-virtual-list')].pop() || null;
  const items = list ? [...list.querySelectorAll('.ds-virtual-list-visible-items > *')] : [];
  const messages = [];
  for (const item of items) {
    const assistant = item.querySelector('.ds-markdown, .ds-assistant-message-main-content');
    if (assistant) {
      const text = renderChildren(assistant).trim();
      if (text) messages.push({ role: 'assistant', text, attachments: collectImages(item) });
      continue;
    }
    const bubble = item.querySelector('.ds-collapsible-text, .ds-message, .fbb737a4') || item;
    let text = clean(bubble.innerText || bubble.textContent || '').trim();
    if (text) messages.push({ role: 'user', text, attachments: collectImages(item) });
  }
  if (!messages.length) {
    const raw = (document.querySelector('main')?.innerText || document.body.innerText || '').trim();
    if (raw) messages.push({ role: 'unknown', text: raw, attachments: [] });
  }
  return { title: document.title, url: location.href, messages, text: messages.map((m) => m.role + ': ' + m.text).join(LF + LF).slice(0, 60000) };
})()`
