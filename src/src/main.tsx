
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createClient, RealtimeChannel } from '@supabase/supabase-js';
import './style.css';

const env = (import.meta as any).env;
const db = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY);
const store = (v?: string) => { if (v !== undefined) localStorage.setItem('sala', v); return localStorage.getItem('sala') || ''; };

function App() {
  const [s, setS] = useState<any>(null), [err, setErr] = useState(''), [mode, setMode] = useState('');
  const [name, setName] = useState(''), [code, setCode] = useState(store()), [end, setEnd] = useState(0), [, tick] = useState(0);
  const [txt, setTxt] = useState<Record<number, string>>({});
  const ch = useRef<RealtimeChannel | null>(null), room = useRef(store()), seq = useRef(0), round = useRef(0);
  const timers = useRef<Record<number, number>>({}), queue = useRef<Promise<any>>(Promise.resolve());

  async function call(act: string, p: object = {}) {
    const id = ++seq.current;
    const { data, error } = await db.rpc('game', { p_act: act, p_code: room.current || null, p });
    if (error) {
      setErr(error.message);
      if (/não está|não encontrada/.test(error.message)) { room.current = store(''); setS(null); }
      return;
    }
    if (act !== 'state') ch.current?.send({ type: 'broadcast', event: 'ping', payload: {} });
    if (id !== seq.current) return;
    setErr(''); room.current = store(data.code); setS(data); setEnd(Date.now() + data.left * 1000);
    if (round.current !== data.round || act === 'join') {
      round.current = data.round;
      setTxt(Object.fromEntries(data.answers.filter((a: any) => a.mine).map((a: any) => [a.cat, a.text])));
    }
  }
  async function auth() {
    if ((await db.auth.getSession()).data.session) return true;
    const { error } = await db.auth.signInAnonymously();
    if (error) setErr(error.message);
    return !error;
  }
  useEffect(() => {
    auth().then(ok => { if (ok && room.current) call('state'); });
    const a = setInterval(() => room.current && call('state'), 2000), b = setInterval(() => tick(x => x + 1), 500);
    return () => { clearInterval(a); clearInterval(b); };
  }, []);
  useEffect(() => {
    if (!s?.code) return;
    ch.current = db.channel('sala:' + s.code).on('broadcast', { event: 'ping' }, () => call('state')).subscribe();
    return () => { db.removeChannel(ch.current!); };
  }, [s?.code]);

  async function enter() {
    if (!(await auth())) return;
    room.current = mode === 'join' ? code.trim().toUpperCase() : '';
    await call(mode, { name });
  }
  const send = (cat: number, text: string) => {
    const r = round.current;
    queue.current = queue.current.then(() => call('answer', { cat, text, round: r }));
  };
  function type(cat: number, v: string) {
    setTxt(t => ({ ...t, [cat]: v }));
    clearTimeout(timers.current[cat]);
    timers.current[cat] = window.setTimeout(() => send(cat, v), 300);
  }
  async function stop() {
    s.cats.forEach((_: string, i: number) => { clearTimeout(timers.current[i]); send(i, txt[i] || ''); });
    await queue.current; await call('stop');
  }
  const logo = <h1 className="logo">{'ADEDONHA'.split('').map((l, i) => <i key={i}>{l}</i>)}</h1>;
  const error = err && <p className="err">{err}</p>;

  if (!s) return <main>{logo}
    {!mode ? <><button onClick={() => setMode('create')}>Criar sala</button><button className="alt" onClick={() => setMode('join')}>Entrar em sala</button></> : <>
      {mode === 'join' && <input placeholder="Código da sala" value={code} onChange={e => setCode(e.target.value.toUpperCase())} />}
      <input placeholder="Seu nome" maxLength={20} value={name} onChange={e => setName(e.target.value)} />
      <button onClick={enter}>{mode === 'join' ? 'Entrar' : 'Criar sala'}</button><button className="alt" onClick={() => setMode('')}>Voltar</button></>}
    {error}</main>;

  const host = s.me === s.host, left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
  const config = (c: object) => call('config', { cats: s.cats, secs: s.secs, total: s.total, rare: s.rare, ...c });
  const move = (i: number) => { const c = [...s.cats]; [c[i - 1], c[i]] = [c[i], c[i - 1]]; config({ cats: c }); };
  const edit = (i: number) => { const v = window.prompt('Nome da categoria (vazio exclui)', s.cats[i]); if (v === null) return; const c = [...s.cats]; v.trim() ? c[i] = v.trim() : c.splice(i, 1); config({ cats: c }); };
  const last = s.total > 0 && s.round >= s.total, need = Math.floor(s.n / 2) + 1;
  const board = <ol className="board">{s.players.map((p: any) => <li key={p.uid}>
    <span>{p.name}{p.uid === s.host && ' 👑'}{!p.online && ' (desconectado)'}</span>
    <b>{s.phase === 'result' && <small>+{p.got} </small>}{p.score}</b></li>)}</ol>;

  return <main>
    <header><span>Sala <b>{s.code}</b></span>{s.round > 0 && <span>Rodada {s.round}{s.total > 0 && ` de ${s.total}`}</span>}
      <button className="link" onClick={() => { room.current = store(''); setS(null); setMode(''); }}>Sair</button></header>
    {error}
    {s.phase === 'lobby' && <>{logo}<h2>Jogadores</h2>{board}<h2>Categorias</h2>
      {s.cats.map((c: string, i: number) => <div className="row" key={i}><span>{c}</span>{host && <>
        <button className="link" disabled={!i} onClick={() => move(i)} aria-label="Subir">↑</button>
        <button className="link" onClick={() => edit(i)}>Editar</button></>}</div>)}
      {host ? <>
        <button className="alt" onClick={() => { const v = window.prompt('Nova categoria'); if (v?.trim()) config({ cats: [...s.cats, v.trim()] }); }}>Adicionar categoria</button>
        <label>Tempo<select value={s.secs} onChange={e => { const v = e.target.value === '0' ? Number(window.prompt('Segundos (20 a 3600)')) || s.secs : +e.target.value; config({ secs: v }); }}>
          {[...new Set([60, 120, 180, 300, 600, s.secs])].map(v => <option key={v} value={v}>{v % 60 ? v + ' s' : v / 60 + ' min'}</option>)}<option value={0}>Personalizado</option></select></label>
        <label>Rodadas<select value={s.total} onChange={e => config({ total: +e.target.value })}>{[0, 3, 5, 8, 10, 15].map(v => <option key={v} value={v}>{v || 'Sem limite'}</option>)}</select></label>
        <label>Incluir K Q W X Y Z<input type="checkbox" checked={s.rare} onChange={e => config({ rare: e.target.checked })} /></label>
        <button onClick={() => call('start')}>Começar partida</button></> : <p>Aguardando o anfitrião começar.</p>}</>}
    {s.phase === 'play' && <>
      <div className="letter" key={s.round}>{s.letter}</div><p className="clock">{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</p>
      {s.part ? <>{s.cats.map((c: string, i: number) => <label className="field" key={i}>{c}<input value={txt[i] || ''} maxLength={60} disabled={!left} onChange={e => type(i, e.target.value)} /></label>)}
        <button className="stop" disabled={s.stopped} onClick={stop}>STOP {s.stops}/{Math.ceil(s.n / 2)}</button></> : <p>Você entra na próxima rodada.</p>}</>}
    {(s.phase === 'vote' || s.phase === 'result') && <>
      <h2>{s.phase === 'vote' ? `Toque para anular (letra ${s.letter})` : `Resultado da letra ${s.letter}`}</h2>
      {s.cats.map((c: string, i: number) => <section key={i}><h3>{c}</h3>
        {s.answers.filter((a: any) => a.cat === i).map((a: any) => <button key={a.id} className={'ans' + ((s.phase === 'vote' ? a.votes >= need : a.void) ? ' void' : '') + (a.voted ? ' voted' : '')}
          disabled={s.phase !== 'vote' || a.mine || !s.part} onClick={() => call('vote', { id: a.id })}>
          <span>{a.text}{a.name && <small>{a.name}</small>}{a.mine && s.phase === 'vote' && <small>sua resposta</small>}</span>
          <b>{s.phase === 'vote' ? `${a.votes}/${need} ${a.votes >= need ? 'anulando' : 'válida'}` : a.void ? 'anulada, 0' : a.pts === 5 ? 'repetida, 5' : 'única, 10'}</b></button>)}
        {!s.answers.some((a: any) => a.cat === i) && <p>Ninguém respondeu.</p>}</section>)}
      {s.phase === 'result' && <><h2>Placar</h2>{board}</>}
      {host ? s.phase === 'vote' ? <button onClick={() => call('close')}>Encerrar votação</button> : <>
        {!last && <button onClick={() => call('start')}>Próxima rodada</button>}
        <button className="alt" onClick={() => call('end')}>Encerrar partida</button></> : <p>O anfitrião avança a partida.</p>}</>}
    {s.phase === 'end' && <><div className="win">🏆<h2>{s.players.filter((p: any) => p.score === s.players[0].score).map((p: any) => p.name).join(' e ')}</h2></div>{board}
      {host && <button onClick={() => call('again')}>Nova partida</button>}</>}
  </main>;
}
createRoot(document.getElementById('root')!).render(<App />);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js');
