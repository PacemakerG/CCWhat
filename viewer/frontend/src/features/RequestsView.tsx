import { useEffect, useMemo, useRef, useState } from 'react';
import type { Raw, Translate } from '../types';
import { useOperation, useResource } from '../core/api';
import { JsonTree, Notice, Copy } from '../components/Common';
import { Markdown } from '../components/Markdown';
import { VirtualList } from '../components/VirtualList';
import { replayRecord } from '../core/replay';
import { TextDiff } from '../components/TextDiff';
import { text } from '../core/format';

export function RequestsView({
  base,
  session,
  date,
  q,
  t,
  onDate,
}: {
  base: string;
  session: string;
  date: string;
  q: string;
  t: Translate;
  onDate: (date: string) => void;
}) {
  const available = useResource<Raw>(base, '/api/req-resp/sessions');
  const dates: string[] = available.data?.sessions?.find((s: Raw) => s.id === session)?.dates || [];
  const chosenDate = date || dates.at(-1) || '';
  const records = useResource<Raw>(
    base,
    session && chosenDate ? '/api/req-resp/records?' + new URLSearchParams({ session, date: chosenDate }) : null,
  );
  const [selected, setSelected] = useState('');
  const [filter, setFilter] = useState(q);
  const [tab, setTab] = useState('response');
  const [compare, setCompare] = useState(false);
  const [edits, setEdits] = useState<Record<number, string>>({});
  const [result, setResult] = useState<Raw | null>(null);
  const operation = useOperation();
  const current = useRef('');

  const list = useMemo(
    () => (records.data?.records || []).filter((r: Raw) => !filter || JSON.stringify(r).toLowerCase().includes(filter.toLowerCase())),
    [records.data, filter],
  );
  const record: Raw | undefined = list.find((r: Raw) => r._record_key === selected) || list[0];
  const key = record?._record_key || '';
  current.current = key;
  const status = useResource<Raw>(base, key ? '/api/replay/status?' + new URLSearchParams({ recordKey: key }) : null);

  useEffect(() => {
    setEdits({});
    setResult(null);
    operation.clearError();
  }, [key]);
  useEffect(() => {
    if (status.data?.hasReplay) setResult(status.data);
  }, [status.data]);

  const send = (original: boolean) =>
    operation.run(async () => {
      if (!record) return;
      const submitted = key;
      const changes = original
        ? []
        : (record._edit_targets || []).flatMap((target: Raw, index: number) =>
            edits[index] !== undefined && edits[index] !== target.text ? [{ path: target.path, editedText: edits[index] }] : [],
          );
      const reply = await replayRecord(base, record, changes);
      if (current.current === submitted) setResult(reply);
    });

  return (
    <section className="feature fill">
      <div className="toolbar">
        <h2>{t('请求与响应', 'Requests & responses')}</h2>
        {list.length > 0 && (
          <span className="inline-count">
            {list.length} {t('条记录', 'records')}
          </span>
        )}
        <select value={chosenDate} aria-label={t('录制日期', 'Recording date')} onChange={(e) => onDate(e.target.value)}>
          {dates.map((d) => (
            <option key={d}>{d}</option>
          ))}
        </select>
        <input placeholder={t('筛选请求…', 'Filter requests…')} value={filter} onChange={(e) => setFilter(e.target.value)} />
        <button onClick={records.reload}>{t('刷新', 'Refresh')}</button>
        <a
          className="button"
          target="_blank"
          rel="noopener noreferrer"
          href={'/req-resp.html?' + new URLSearchParams({ session, date: chosenDate, q: filter })}
        >
          {t('独立打开', 'Open separately')}
        </a>
      </div>

      <Notice
        loading={available.loading || records.loading}
        error={available.error || records.error}
        retry={available.error ? available.reload : records.reload}
        t={t}
      />
      {!available.loading && !dates.length && <div className="empty">{t('当前会话没有录制请求', 'No recorded requests for this session')}</div>}

      {dates.length > 0 && (
        <div className="request-layout">
          <VirtualList
            items={list}
            label={t('请求列表', 'Request list')}
            rowHeight={68}
            selectedIndex={list.indexOf(record)}
            render={(r: Raw) => {
              const code = Number(r.response?.status_code || r.response?.status || 0);
              const codeClass = code >= 400 ? 'req-status-err' : code >= 200 && code < 300 ? 'req-status-ok' : '';
              return (
                <button className={'trace-row ' + (r === record ? 'selected' : '')} onClick={() => setSelected(r._record_key)}>
                  <span className="row-content">
                    <strong>
                      {r.method || r.request?.method || 'POST'} {r.request?.url || r.url}
                    </strong>
                    <small>
                      {r.timestamp}
                      {code ? (
                        <>
                          {' · '}
                          <span className={codeClass}>{code}</span>
                        </>
                      ) : null}
                    </small>
                  </span>
                </button>
              );
            }}
          />
          {record && (
            <div className="request-detail scroll">
              <div className="tabs">
                {[
                  ['request', '请求', 'Request'],
                  ['response', '响应', 'Response'],
                  ['replay', '编辑与回放', 'Edit & replay'],
                ].map(([id, zh, en]) => (
                  <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>
                    {t(zh, en)}
                  </button>
                ))}
              </div>
              <div className="request-detail-body">
                {tab === 'request' && (
                  <>
                    <div className="inspector-actions">
                      <Copy value={text(record.request)} t={t} />
                    </div>
                    <JsonTree value={record.request} />
                  </>
                )}
                {tab === 'response' && (
                  <>
                    <Markdown value={text(record._response?.content || record.response?.body)} t={t} />
                    <JsonTree value={record._response || record.response} name="Response" />
                    {record.sse_events && <JsonTree value={record.sse_events} name="SSE" />}
                  </>
                )}
                {tab === 'replay' && (
                  <>
                    {!record._can_replay ? (
                      <p className="notice">{t('此记录不是完整、可回放的 JSON POST 请求。', 'This record is not a complete replayable JSON POST request.')}</p>
                    ) : (
                      <>
                        <p className="muted">{t('仅修改文本字段；发送会实际调用模型服务。', 'Only text fields are edited. Sending calls the model service.')}</p>
                        {(record._edit_targets || []).map((target: Raw, index: number) => (
                          <label key={JSON.stringify(target.path)} className="edit-target">
                            {target.role} · {target.path.join('.')}
                            <textarea
                              disabled={operation.busy}
                              value={edits[index] ?? target.text}
                              onChange={(e) => setEdits({ ...edits, [index]: e.target.value })}
                            />
                          </label>
                        ))}
                        <div className="toolbar">
                          <button disabled={operation.busy || status.data?.isLoading} onClick={() => send(true)}>
                            {t('发送原始请求', 'Send original')}
                          </button>
                          <button className="primary" disabled={operation.busy || status.data?.isLoading} onClick={() => send(false)}>
                            {t('发送修改后的请求', 'Send edited')}
                          </button>
                        </div>
                      </>
                    )}
                    <Notice loading={operation.busy} error={operation.error || result?.error} t={t} />
                    {result?.result && (
                      <>
                        <h3>{t('回放结果', 'Replay result')}</h3>
                        <JsonTree value={result.appliedEdits} name={t('实际修改', 'Applied edits')} />
                        <Markdown value={text(result.result.content || result.result.body || result.result)} t={t} />
                        <JsonTree value={result.result} />
                        <div className="inspector-actions">
                          <button onClick={() => setCompare((v) => !v)}>{t('比较原始与回放响应', 'Compare original and replay response')}</button>
                        </div>
                        {compare && (
                          <div className="replay-diff">
                            <TextDiff
                              before={text(record._response?.content || record.response?.body)}
                              after={text(result.result.content || result.result)}
                              t={t}
                            />
                          </div>
                        )}
                      </>
                    )}
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
