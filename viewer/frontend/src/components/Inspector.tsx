import { useState } from 'react';
import type { TraceEvent, Translate, Raw } from '../types';
import { Copy, JsonTree, Notice } from './Common';
import { CloseIcon } from './Icons';
import { Markdown } from './Markdown';
import { text, timestamp } from '../core/format';
import { useResource } from '../core/api';

export function Inspector({
  event,
  base,
  session,
  t,
  onClose,
  onRequests,
}: {
  event: TraceEvent;
  base: string;
  session: string;
  t: Translate;
  onClose: () => void;
  onRequests: () => void;
}) {
  const [tab, setTab] = useState('content');
  const linked = useResource<Raw>(
    base,
    tab === 'http' && event.messageId ? `/api/message-http/${encodeURIComponent(session)}/${encodeURIComponent(event.messageId)}` : null,
  );
  const formattedTime = timestamp(event.timestamp);

  return (
    <aside className="inspector">
      <header>
        <div className="inspector-heading">
          <h2>{event.toolName || event.role}</h2>
        </div>
        <button className="icon-btn" onClick={onClose} aria-label={t('关闭详情', 'Close inspector')}>
          <CloseIcon />
        </button>
      </header>
      <div className="inspector-meta">
        <span>
          {event.agent} · {event.kind}
          {formattedTime ? ' · ' + formattedTime : ''}
        </span>
        <code>{event.id}</code>
      </div>
      <div className="tabs">
        {[
          ['content', '内容', 'Content'],
          ['raw', '原始 JSON', 'Raw JSON'],
          ['http', '关联请求', 'Requests'],
        ].map(([id, zh, en]) => (
          <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>
            {t(zh, en)}
          </button>
        ))}
      </div>
      <div className="inspector-body">
        {tab === 'content' && (
          <>
            <div className="inspector-actions">
              <Copy value={event.text} t={t} />
            </div>
            <Markdown value={event.text} t={t} />
            {event.kind === 'tool_call' && <JsonTree value={event.content} name={t('工具输入', 'Tool input')} />}
            <JsonTree value={event.usage} name={t('用量', 'Usage')} />
          </>
        )}
        {tab === 'raw' && (
          <>
            <div className="inspector-actions">
              <Copy value={text(event.raw)} t={t} />
            </div>
            <JsonTree value={event.raw} />
          </>
        )}
        {tab === 'http' && (
          <>
            <div className="inspector-actions">
              <button onClick={onRequests}>{t('查看会话所有请求', 'All session requests')}</button>
            </div>
            <Notice {...linked} retry={linked.reload} t={t} />
            {!event.messageId && <p className="muted">{t('此事件没有可关联的模型消息 ID。', 'This event has no model message ID.')}</p>}
            {linked.data && <JsonTree value={linked.data.records} />}
          </>
        )}
      </div>
    </aside>
  );
}
