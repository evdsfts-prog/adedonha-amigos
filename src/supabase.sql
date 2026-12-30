create table rooms(code text primary key, host uuid not null, cats jsonb not null default '["Nome","Lugar","Objeto","Minha sogra é...","Parte do corpo humano","Filme","Série ou novela","Comida"]', secs int not null default 120, total int not null default 0, rare bool not null default false, phase text not null default 'lobby', round int not null default 0, letter text, used text not null default '', ends_at timestamptz);
create table players(code text references rooms on delete cascade, uid uuid, name text not null, score int not null default 0, seen timestamptz default now(), joined timestamptz default now(), primary key(code,uid));
create table round_players(code text references rooms on delete cascade, round int, uid uuid, stop bool not null default false, primary key(code,round,uid));
create table answers(id bigserial primary key, code text references rooms on delete cascade, round int, uid uuid, cat int, body text, void bool not null default false, pts int, unique(code,round,uid,cat));
create table votes(aid bigint references answers on delete cascade, uid uuid, primary key(aid,uid));
-- RLS sem políticas: ninguém lê ou grava direto. Tudo passa pela função game().
alter table rooms enable row level security;
alter table players enable row level security;
alter table round_players enable row level security;
alter table answers enable row level security;
alter table votes enable row level security;

create or replace function norm(t text) returns text language sql immutable as $$ select lower(regexp_replace(btrim(t),'\s+',' ','g')) $$;

create or replace function game(p_act text, p_code text default null, p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path=public as $$
declare me uuid := auth.uid(); r rooms; n int; k int; l text; pool text; nm text := left(btrim(coalesce(p->>'name','')),20);
begin
  if me is null then raise 'Sem sessão'; end if;
  if p_act='create' then
    if nm='' then raise 'Informe seu nome'; end if;
    loop
      p_code := upper(substr(md5(gen_random_uuid()::text),1,5));
      begin insert into rooms(code,host) values(p_code,me); exit; exception when unique_violation then end;
    end loop;
    insert into players(code,uid,name) values(p_code,me,nm);
  end if;
  p_code := upper(btrim(p_code));
  select * into r from rooms where code=p_code for update;
  if not found then raise 'Sala não encontrada'; end if;
  if p_act='join' then
    if nm='' then raise 'Informe seu nome'; end if;
    insert into players(code,uid,name) values(p_code,me,nm) on conflict(code,uid) do update set name=excluded.name;
  end if;
  update players set seen=now() where code=p_code and uid=me;
  if not found then raise 'Você não está nesta sala'; end if;
  -- anfitrião sumido por 30s: passa a vez
  if not exists(select 1 from players where code=p_code and uid=r.host and seen>now()-interval '30 seconds') then
    update rooms set host=me where code=p_code; r.host:=me;
  end if;
  -- cronômetro (2s de tolerância para o último envio)
  if r.phase='play' and now()>r.ends_at+interval '2 seconds' then r.phase:='vote'; end if;

  if p_act='config' and r.host=me and r.phase='lobby' then
    if jsonb_array_length(p->'cats') not between 1 and 20 then raise 'Use de 1 a 20 categorias'; end if;
    r.cats:=p->'cats'; r.secs:=greatest(20,least(3600,(p->>'secs')::int)); r.total:=greatest(0,(p->>'total')::int); r.rare:=(p->>'rare')::bool;
  elsif p_act='start' and r.host=me and r.phase in('lobby','result') then
    pool := 'ABCDEFGHIJLMNOPRSTUV' || case when r.rare then 'KQWXYZ' else '' end;
    select c into l from regexp_split_to_table(pool,'') c where position(c in r.used)=0 order by random() limit 1;
    if l is null then
      select c into l from regexp_split_to_table(pool,'') c where c is distinct from r.letter order by random() limit 1; r.used:='';
    end if;
    r.letter:=l; r.used:=r.used||l; r.round:=r.round+1; r.phase:='play'; r.ends_at:=now()+make_interval(secs=>r.secs);
    insert into round_players(code,round,uid) select code,r.round,uid from players where code=p_code and seen>now()-interval '15 seconds';
  elsif p_act='answer' and r.phase='play' and (p->>'round')::int=r.round
    and exists(select 1 from round_players where code=p_code and round=r.round and uid=me)
    and (p->>'cat')::int between 0 and jsonb_array_length(r.cats)-1 then
    if btrim(p->>'text')='' then delete from answers where code=p_code and round=r.round and uid=me and cat=(p->>'cat')::int;
    else insert into answers(code,round,uid,cat,body) values(p_code,r.round,me,(p->>'cat')::int,left(btrim(p->>'text'),60))
      on conflict(code,round,uid,cat) do update set body=excluded.body;
    end if;
  elsif p_act='stop' and r.phase='play' then
    update round_players set stop=true where code=p_code and round=r.round and uid=me;
    select count(*), count(*) filter(where stop) into n,k from round_players where code=p_code and round=r.round;
    if k>=ceil(n/2.0) then r.phase:='vote'; end if;
  elsif p_act='vote' and r.phase='vote' and exists(select 1 from round_players where code=p_code and round=r.round and uid=me)
    and exists(select 1 from answers where id=(p->>'id')::bigint and code=p_code and round=r.round and uid<>me) then
    delete from votes where aid=(p->>'id')::bigint and uid=me;
    if not found then insert into votes values((p->>'id')::bigint,me); end if;
  elsif p_act='close' and r.host=me and r.phase='vote' then
    select count(*) into n from round_players where code=p_code and round=r.round;
    update answers a set void=(select count(*) from votes v where v.aid=a.id)*2>n where a.code=p_code and a.round=r.round;
    update answers a set pts=case when a.void then 0 when exists(select 1 from answers b where b.code=a.code and b.round=a.round and b.cat=a.cat and b.uid<>a.uid and not b.void and norm(b.body)=norm(a.body)) then 5 else 10 end where a.code=p_code and a.round=r.round;
    update players q set score=score+coalesce((select sum(pts) from answers a where a.code=p_code and a.round=r.round and a.uid=q.uid),0) where q.code=p_code;
    r.phase:='result';
  elsif p_act='end' and r.host=me and r.phase='result' then r.phase:='end';
  elsif p_act='again' and r.host=me and r.phase='end' then
    delete from answers where code=p_code; delete from round_players where code=p_code;
    update players set score=0 where code=p_code;
    r.phase:='lobby'; r.round:=0; r.used:='';
  end if;
  update rooms set cats=r.cats,secs=r.secs,total=r.total,rare=r.rare,phase=r.phase,round=r.round,letter=r.letter,used=r.used,ends_at=r.ends_at where code=p_code;

  return jsonb_build_object('code',r.code,'host',r.host,'me',me,'cats',r.cats,'secs',r.secs,'total',r.total,'rare',r.rare,'phase',r.phase,'round',r.round,'letter',r.letter,
    'left',greatest(0,extract(epoch from r.ends_at-now())),
    'players',(select jsonb_agg(jsonb_build_object('uid',q.uid,'name',q.name,'score',q.score,'online',q.seen>now()-interval '10 seconds',
      'got',(select coalesce(sum(pts),0) from answers a where a.code=p_code and a.round=r.round and a.uid=q.uid)) order by q.score desc,q.joined) from players q where q.code=p_code),
    'part',exists(select 1 from round_players where code=p_code and round=r.round and uid=me),
    'n',(select count(*) from round_players where code=p_code and round=r.round),
    'stops',(select count(*) from round_players where code=p_code and round=r.round and stop),
    'stopped',exists(select 1 from round_players where code=p_code and round=r.round and uid=me and stop),
    'answers',(select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'cat',a.cat,'text',a.body,'mine',a.uid=me,
      'votes',(select count(*) from votes v where v.aid=a.id),'voted',exists(select 1 from votes v where v.aid=a.id and v.uid=me),
      'void',a.void,'pts',a.pts,'name',case when r.phase in('result','end') then (select name from players q where q.code=p_code and q.uid=a.uid) end) order by a.cat,md5(a.id::text)),'[]')
      from answers a where a.code=p_code and a.round=r.round and (r.phase<>'play' or a.uid=me)));
end $$;
revoke all on function game(text,text,jsonb) from public, anon;
grant execute on function game(text,text,jsonb) to authenticated;
