create table if not exists settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);

-- Регуляторика: документы и их абзацы (пункты/статьи)
create table if not exists documents (
  id serial primary key,
  slug text unique not null,
  short_name text not null,
  title text not null,
  kind text not null default 'regulation',   -- regulation | template
  edition_note text,                          -- редакция/дата, чтобы не ссылаться на утратившую силу норму
  lex_doc_id text,                            -- id документа на lex.uz (для ссылок на якоря)
  source_file text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- scope: 'all' — для любых проектов; 'law' — только для законопроектов (не подмешивается в проверку приказов)
alter table documents add column if not exists scope text not null default 'all';

create table if not exists clauses (
  id serial primary key,
  document_id int not null references documents(id) on delete cascade,
  seq int not null,
  anchor_id text,                -- id абзаца на lex.uz
  css_class text,
  heading_path text,             -- «Илова › 3-боб › 12-модда»
  number text,                   -- «12-модда», «45.», «3)» если есть
  text text not null,
  is_note boolean not null default false  -- служебная пометка об изменениях
);
create index if not exists clauses_doc_seq on clauses(document_id, seq);

-- Проекты документов
create table if not exists drafts (
  id serial primary key,
  title text not null default 'Янги лойиҳа',
  doc_type text not null,        -- minister_order | vm_resolution | president_resolution | president_decree | hr_order | other
  content text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- асл Word-файл (юкланган .docx): изоҳларни жадвалларни бузмасдан шу файлга қўшиш учун
alter table drafts add column if not exists source_docx bytea;

create table if not exists draft_versions (
  id serial primary key,
  draft_id int not null references drafts(id) on delete cascade,
  content text not null,
  label text,
  created_at timestamptz not null default now()
);

create table if not exists reviews (
  id serial primary key,
  draft_id int not null references drafts(id) on delete cascade,
  version_id int references draft_versions(id) on delete set null,
  model text,
  summary text,
  created_at timestamptz not null default now()
);

create table if not exists findings (
  id serial primary key,
  review_id int not null references reviews(id) on delete cascade,
  severity text not null,        -- critical | major | minor | advice
  quote text,                    -- фрагмент проекта
  problem text not null,
  suggestion text,               -- предложенная формулировка
  explanation text,              -- «почему», голос наставника
  basis text not null default 'none',  -- norm | opinion
  norm_clause_id int references clauses(id) on delete set null,
  norm_quote text,
  status text not null default 'pending',  -- pending | accepted | edited | rejected
  final_text text,
  decided_at timestamptz
);

-- Кеш ответов lex.uz (чтобы не ходить на сайт повторно)
create table if not exists lex_cache (
  path text primary key,
  status int not null,
  body text not null,
  fetched_at timestamptz not null default now()
);

-- Результаты проверки ссылок проекта на другие акты
create table if not exists ref_checks (
  id serial primary key,
  draft_id int not null references drafts(id) on delete cascade,
  raw text not null,              -- как ссылка записана в проекте
  verdict text not null,          -- in_force | lost_force | inactive | not_found | ambiguous | error
  lex_id text,
  title text,
  url text,
  detail text,
  checked_at timestamptz not null default now()
);
create index if not exists ref_checks_draft on ref_checks(draft_id);

-- замечания, основанные на проверке по lex.uz (а не на загруженной регуляторике)
alter table findings add column if not exists source_label text;
alter table findings add column if not exists source_url text;

-- Учёт расхода токенов (чтобы видеть, что и сколько стоит)
create table if not exists usage_log (
  id serial primary key,
  at timestamptz not null default now(),
  kind text not null,             -- review | skeleton | mentor | refs
  model text not null,
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  cache_read int not null default 0,
  cache_write int not null default 0
);

-- Если текст проекта и настройки не менялись, повторная проверка не нужна
alter table reviews add column if not exists content_hash text;

-- Раздел проекта, к которому относится замечание, и отчёт о покрытии проверки
alter table findings add column if not exists section_label text;
alter table reviews add column if not exists coverage text;
