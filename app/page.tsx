'use client';

import { useEffect, useMemo, useState } from 'react';
import { createBrowserSupabase } from '@/lib/supabase';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  LineChart,
  Line,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts';

type Trade = {
  id: string;
  user_id?: string;
  date: string;
  expiry_date: string;
  ticker: string;
  cycle_id: string;
  trade_type: string;
  strike: number;
  underlying_price: number;
  premium: number;
  capital_used: number;
  result: number;
  days_held: number;
  status: string;
  shares_assigned: number;
  shares_held: number;
  avg_share_cost: number;
  notes: string;
  created_at?: string;
  updated_at?: string;
};

type SupabaseConfig = { url: string; anonKey: string };

type SessionShape = { access_token: string; user: { id: string; email?: string } } | null;

const CACHE_KEY = 'wheel_dashboard_cloud_cache_v1';
const CONFIG_KEY = 'wheel_dashboard_supabase_config_v1';
const COLORS = ['#2563eb', '#10b981', '#f59e0b', '#8b5cf6', '#ef4444', '#06b6d4'];

const blankForm: Omit<Trade, 'id'> = {
  date: '',
  expiry_date: '',
  ticker: '',
  cycle_id: '',
  trade_type: 'Cash-Secured Put',
  strike: 0,
  underlying_price: 0,
  premium: 0,
  capital_used: 0,
  result: 0,
  days_held: 0,
  status: 'Open',
  shares_assigned: 0,
  shares_held: 0,
  avg_share_cost: 0,
  notes: '',
};

const demoTrades: Trade[] = [
  { id: 'demo-1', date: '2026-03-01', expiry_date: '2026-03-14', ticker: 'IBIT', cycle_id: 'IBIT-1', trade_type: 'Cash-Secured Put', strike: 48, underlying_price: 49.2, premium: 145, capital_used: 4800, result: 145, days_held: 13, status: 'Expired', shares_assigned: 0, shares_held: 0, avg_share_cost: 0, notes: 'Premium capture.' },
  { id: 'demo-2', date: '2026-03-14', expiry_date: '2026-03-28', ticker: 'ASTS', cycle_id: 'ASTS-1', trade_type: 'Cash-Secured Put', strike: 30, underlying_price: 31.4, premium: 120, capital_used: 3000, result: -210, days_held: 14, status: 'Assigned', shares_assigned: 100, shares_held: 100, avg_share_cost: 28.8, notes: 'Accepted assignment.' },
  { id: 'demo-3', date: '2026-03-20', expiry_date: '2026-03-27', ticker: 'ASTS', cycle_id: 'ASTS-1', trade_type: 'Covered Call', strike: 34, underlying_price: 29.7, premium: 88, capital_used: 3000, result: 88, days_held: 7, status: 'Open', shares_assigned: 0, shares_held: 100, avg_share_cost: 28.8, notes: 'Recovery call.' },
];

function makeId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function readCache(): Trade[] {
  if (typeof window === 'undefined') return demoTrades;
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? JSON.parse(raw) : demoTrades;
  } catch {
    return demoTrades;
  }
}

function saveCache(trades: Trade[]) {
  if (typeof window !== 'undefined') localStorage.setItem(CACHE_KEY, JSON.stringify(trades));
}

function readConfig(): SupabaseConfig {
  const env = {
    url: process.env.NEXT_PUBLIC_SUPABASE_URL || '',
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '',
  };
  if (typeof window === 'undefined') return env;
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return {
      url: env.url || parsed.url || '',
      anonKey: env.anonKey || parsed.anonKey || '',
    };
  } catch {
    return env;
  }
}

function saveConfig(config: SupabaseConfig) {
  if (typeof window !== 'undefined') localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
}

function number(v: number) {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(v || 0);
}
function currency(v: number) { return `$${number(v)}`; }
function percent(v: number) { return `${number(v)}%`; }
function daysBetween(a?: string, b?: string) {
  if (!a || !b) return 0;
  return Math.max(1, Math.round((new Date(b).getTime() - new Date(a).getTime()) / 86400000));
}
function calcApr(t: Trade) {
  const held = Number(t.days_held || 0) || daysBetween(t.date, t.expiry_date);
  if (!held || !t.capital_used) return 0;
  return (t.result / t.capital_used) * (365 / held) * 100;
}
function cls(...x: Array<string | false | null | undefined>) { return x.filter(Boolean).join(' '); }

export default function Page() {
  const [config, setConfig] = useState<SupabaseConfig>(readConfig());
  const [client, setClient] = useState<any>(null);
  const [session, setSession] = useState<SessionShape>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [trades, setTrades] = useState<Trade[]>(readCache());
  const [form, setForm] = useState<Omit<Trade, 'id'>>(blankForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [tab, setTab] = useState<'auth' | 'dashboard' | 'trades' | 'ibkr' | 'backup' | 'setup'>('auth');
  const [flexQueryId, setFlexQueryId] = useState('');
  const [flexToken, setFlexToken] = useState('');
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');

  useEffect(() => { saveCache(trades); }, [trades]);

  useEffect(() => {
    if (!config.url || !config.anonKey) {
      setClient(null);
      return;
    }
    try {
      setClient(createBrowserSupabase(config.url, config.anonKey));
    } catch {
      setError('Invalid Supabase config.');
      setClient(null);
    }
  }, [config]);

  useEffect(() => {
    if (!client) return;
    client.auth.getSession().then(({ data }: any) => setSession(data.session || null));
    const { data: { subscription } } = client.auth.onAuthStateChange((_evt: string, next: any) => setSession(next || null));
    return () => subscription.unsubscribe();
  }, [client]);

  useEffect(() => {
    if (session?.user && client) {
      void loadTrades();
      void loadFlexConfig();
    }
  }, [session, client]);

  async function loadTrades() {
    if (!client || !session?.user) return;
    setSyncing(true);
    setError('');
    const { data, error: e } = await client.from('trades').select('*').order('date', { ascending: false }).order('created_at', { ascending: false });
    setSyncing(false);
    if (e) return setError(e.message);
    setTrades((data || []) as Trade[]);
    setMessage('Synced from Supabase.');
  }

  async function handleAuth() {
    if (!client) return setError('Add Supabase config first.');
    setLoading(true); setError(''); setMessage('');
    const action = authMode === 'signin' ? client.auth.signInWithPassword : client.auth.signUp;
    const { error: e } = await action({ email, password });
    setLoading(false);
    if (e) return setError(e.message);
    setMessage(authMode === 'signup' ? 'Account created. Check email if confirmation is enabled.' : 'Signed in.');
  }

  async function signOut() {
    if (!client) return;
    await client.auth.signOut();
    setMessage('Signed out.');
  }

  async function saveTrade() {
    if (!client || !session?.user) return setError('Sign in first.');
    if (!form.date || !form.ticker || !form.capital_used) return setError('Date, ticker, and capital used are required.');
    setLoading(true); setError('');
    const payload = {
      id: editingId || makeId(),
      user_id: session.user.id,
      ...form,
      ticker: form.ticker.toUpperCase(),
      cycle_id: form.cycle_id.toUpperCase(),
      days_held: Number(form.days_held || 0) || daysBetween(form.date, form.expiry_date),
      updated_at: new Date().toISOString(),
    };
    const { error: e } = await client.from('trades').upsert(payload);
    setLoading(false);
    if (e) return setError(e.message);
    setEditingId(null); setForm(blankForm); setMessage('Trade saved.');
    await loadTrades();
  }

  async function removeTrade(id: string) {
    if (!client || !session?.user) return;
    const { error: e } = await client.from('trades').delete().eq('id', id);
    if (e) return setError(e.message);
    setTrades((prev) => prev.filter((t) => t.id !== id));
  }

  function editTrade(t: Trade) {
    setEditingId(t.id);
    setForm({
      date: t.date, expiry_date: t.expiry_date, ticker: t.ticker, cycle_id: t.cycle_id, trade_type: t.trade_type,
      strike: t.strike, underlying_price: t.underlying_price, premium: t.premium, capital_used: t.capital_used,
      result: t.result, days_held: t.days_held, status: t.status, shares_assigned: t.shares_assigned,
      shares_held: t.shares_held, avg_share_cost: t.avg_share_cost, notes: t.notes,
    });
    setTab('trades');
  }

  async function loadFlexConfig() {
    if (!client || !session?.user) return;
    const { data, error: e } = await client.from('ibkr_flex_configs').select('flex_query_id, token').maybeSingle();
    if (e) return;
    if (data) { setFlexQueryId(data.flex_query_id || ''); setFlexToken(data.token || ''); }
  }

  async function saveFlexConfig() {
    if (!client || !session?.user) return setError('Sign in first.');
    if (!flexQueryId || !flexToken) return setError('Flex Query ID and token are required.');
    const { error: e } = await client.from('ibkr_flex_configs').upsert({
      user_id: session.user.id,
      flex_query_id: flexQueryId,
      token: flexToken,
      updated_at: new Date().toISOString(),
    });
    if (e) return setError(e.message);
    setMessage('IBKR Flex config saved.');
  }

  async function runIbkrImport() {
    if (!session?.user) return setError('Sign in first.');
    if (!flexQueryId || !flexToken) return setError('Save your Flex Query ID and token first.');
    setLoading(true); setError(''); setMessage('');
    try {
      const res = await fetch('/api/ibkr-flex-import', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          supabaseUrl: config.url,
          supabaseAnonKey: config.anonKey,
          accessToken: session.access_token,
          flexQueryId,
          flexToken,
          importMode,
        }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload?.error || 'Import failed.');
      setMessage(`Imported ${payload.importedCount || 0} trades from IBKR Flex.`);
      await loadTrades();
    } catch (e: any) {
      setError(e?.message || 'Import failed.');
    } finally {
      setLoading(false);
    }
  }

  function exportJson() {
    const blob = new Blob([JSON.stringify(trades, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob); const a = document.createElement('a');
    a.href = url; a.download = 'wheel-trades.json'; a.click(); URL.revokeObjectURL(url);
  }
  function exportCsv() {
    const headers = ['date','expiry_date','ticker','cycle_id','trade_type','strike','underlying_price','premium','capital_used','result','days_held','status','shares_assigned','shares_held','avg_share_cost','notes'];
    const rows = trades.map((t) => headers.map((h) => `"${String((t as any)[h] ?? '').replaceAll('"','""')}"`).join(','));
    const blob = new Blob([[headers.join(','), ...rows].join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob); const a = document.createElement('a');
    a.href = url; a.download = 'wheel-trades.csv'; a.click(); URL.revokeObjectURL(url);
  }
  function importJson(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const parsed = JSON.parse(String(ev.target?.result || '[]'));
        if (Array.isArray(parsed)) { setTrades(parsed); saveCache(parsed); setMessage('JSON imported into local cache.'); }
      } catch { setError('Could not import JSON.'); }
    };
    reader.readAsText(file);
  }

  const metrics = useMemo(() => {
    const totalPremium = trades.reduce((s, t) => s + Number(t.premium || 0), 0);
    const totalPnL = trades.reduce((s, t) => s + Number(t.result || 0), 0);
    const totalCapital = trades.reduce((s, t) => s + Number(t.capital_used || 0), 0);
    const closed = trades.filter((t) => t.status !== 'Open');
    const wins = closed.filter((t) => t.result > 0).length;
    const aprs = trades.map(calcApr);
    return {
      totalPremium, totalPnL, totalCapital,
      openTrades: trades.filter((t) => t.status === 'Open').length,
      winRate: closed.length ? (wins / closed.length) * 100 : 0,
      avgApr: aprs.length ? aprs.reduce((a,b) => a+b, 0) / aprs.length : 0,
    };
  }, [trades]);

  const monthlyData = useMemo(() => {
    const map: Record<string, { month: string; pnl: number }> = {};
    [...trades].sort((a,b) => a.date.localeCompare(b.date)).forEach((t) => {
      const month = (t.date || '').slice(0, 7); if (!map[month]) map[month] = { month, pnl: 0 }; map[month].pnl += Number(t.result || 0);
    });
    return Object.values(map);
  }, [trades]);

  const cumulativeData = useMemo(() => {
    let run = 0;
    return [...trades].sort((a,b) => a.date.localeCompare(b.date)).map((t) => { run += Number(t.result || 0); return { date: t.date, cumulative: run }; });
  }, [trades]);

  const statusData = useMemo(() => {
    const map: Record<string, number> = {};
    trades.forEach((t) => { map[t.status] = (map[t.status] || 0) + 1; });
    return Object.entries(map).map(([name, value]) => ({ name, value }));
  }, [trades]);

  const setupSql = `create table if not exists public.trades (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  date date not null,
  expiry_date date,
  ticker text not null,
  cycle_id text,
  trade_type text not null,
  strike numeric default 0,
  underlying_price numeric default 0,
  premium numeric default 0,
  capital_used numeric default 0,
  result numeric default 0,
  days_held integer default 0,
  status text default 'Open',
  shares_assigned integer default 0,
  shares_held integer default 0,
  avg_share_cost numeric default 0,
  notes text default '',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists public.ibkr_flex_configs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  flex_query_id text not null,
  token text not null,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

alter table public.trades enable row level security;
alter table public.ibkr_flex_configs enable row level security;

drop policy if exists "Users can view own trades" on public.trades;
drop policy if exists "Users can insert own trades" on public.trades;
drop policy if exists "Users can update own trades" on public.trades;
drop policy if exists "Users can delete own trades" on public.trades;
create policy "Users can view own trades" on public.trades for select using (auth.uid() = user_id);
create policy "Users can insert own trades" on public.trades for insert with check (auth.uid() = user_id);
create policy "Users can update own trades" on public.trades for update using (auth.uid() = user_id);
create policy "Users can delete own trades" on public.trades for delete using (auth.uid() = user_id);

drop policy if exists "Users can view own flex config" on public.ibkr_flex_configs;
drop policy if exists "Users can insert own flex config" on public.ibkr_flex_configs;
drop policy if exists "Users can update own flex config" on public.ibkr_flex_configs;
drop policy if exists "Users can delete own flex config" on public.ibkr_flex_configs;
create policy "Users can view own flex config" on public.ibkr_flex_configs for select using (auth.uid() = user_id);
create policy "Users can insert own flex config" on public.ibkr_flex_configs for insert with check (auth.uid() = user_id);
create policy "Users can update own flex config" on public.ibkr_flex_configs for update using (auth.uid() = user_id);
create policy "Users can delete own flex config" on public.ibkr_flex_configs for delete using (auth.uid() = user_id);`;

  const routeCode = `import { createClient } from '@supabase/supabase-js';
import { XMLParser } from 'fast-xml-parser';

export async function POST(req: Request) {
  const { supabaseUrl, supabaseAnonKey, accessToken, flexQueryId, flexToken, importMode } = await req.json();

  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: 'Bearer ' + accessToken } },
  });

  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const parser = new XMLParser({ ignoreAttributes: false });
  const ua = 'Vercel-IBKR-Flex-Importer/1.0';
  const sendUrl = 'https://ndcdyn.interactivebrokers.com/AccountManagement/FlexWebService/SendRequest?t=' + encodeURIComponent(flexToken) + '&q=' + encodeURIComponent(flexQueryId) + '&v=3';
  const sendRes = await fetch(sendUrl, { headers: { 'User-Agent': ua } });
  const sendXml = await sendRes.text();
  const sendObj = parser.parse(sendXml);
  const refCode = sendObj?.FlexStatementResponse?.ReferenceCode;
  if (!refCode) return Response.json({ error: 'Could not get IBKR reference code', raw: sendXml }, { status: 400 });

  const getUrl = 'https://ndcdyn.interactivebrokers.com/AccountManagement/FlexWebService/GetStatement?t=' + encodeURIComponent(flexToken) + '&q=' + encodeURIComponent(refCode) + '&v=3';
  let statementXml = '';
  for (let i = 0; i < 10; i++) {
    const res = await fetch(getUrl, { headers: { 'User-Agent': ua } });
    statementXml = await res.text();
    if (!statementXml.includes('Statement generation in progress')) break;
    await new Promise(r => setTimeout(r, 1500));
  }

  const statementObj = parser.parse(statementXml);
  const rawTrades = statementObj?.FlexQueryResponse?.FlexStatements?.FlexStatement?.Trades?.Trade || [];
  const rows = Array.isArray(rawTrades) ? rawTrades : [rawTrades];

  const mapped = rows.filter(Boolean).map((row) => ({
    id: String(row.transactionID || row.tradeID || crypto.randomUUID()),
    user_id: userData.user.id,
    date: String(row.tradeDate || '').slice(0, 10),
    expiry_date: String(row.expiry || '').slice(0, 10),
    ticker: String(row.symbol || row.underlyingSymbol || '').toUpperCase(),
    cycle_id: String(row.symbol || row.underlyingSymbol || '').toUpperCase(),
    trade_type: String(row.buySell || '').toLowerCase().includes('sell') ? 'Option Sell' : 'Option Buy',
    strike: Number(row.strike || 0),
    underlying_price: 0,
    premium: Math.abs(Number(row.proceeds || row.tradeMoney || 0)),
    capital_used: 0,
    result: 0,
    days_held: 0,
    status: 'Imported',
    shares_assigned: 0,
    shares_held: 0,
    avg_share_cost: 0,
    notes: 'Imported from IBKR Flex',
  }));

  if (importMode === 'replace') await supabase.from('trades').delete().eq('user_id', userData.user.id);
  const { error: upsertError } = await supabase.from('trades').upsert(mapped);
  if (upsertError) return Response.json({ error: upsertError.message }, { status: 400 });
  return Response.json({ importedCount: mapped.length });
}`;

  return (
    <main style={{ maxWidth: 1320, margin: '0 auto', padding: 24 }}>
      <div style={{ display:'flex', justifyContent:'space-between', gap:16, alignItems:'end', flexWrap:'wrap', marginBottom:16 }}>
        <div>
          <h1 style={{ margin:0, fontSize: 34 }}>Wheel Dashboard Cloud</h1>
          <div style={{ color:'#64748b', marginTop:6 }}>Next.js version with Supabase login and IBKR Flex import.</div>
        </div>
        <div style={{ background:'#dbeafe', color:'#1d4ed8', padding:'10px 14px', borderRadius:999, fontWeight:700 }}>Vercel-ready Next.js</div>
      </div>

      {!!message && <Notice tone="ok" text={message} />}
      {!!error && <Notice tone="error" text={error} />}
      {!client && <Notice tone="warn" text="Supabase is not configured yet. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in Vercel or paste them into the Auth tab." />}

      <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit,minmax(180px,1fr))', gap:16, marginBottom:20 }}>
        <Metric title="Total P&L" value={currency(metrics.totalPnL)} />
        <Metric title="Premium Collected" value={currency(metrics.totalPremium)} />
        <Metric title="Win Rate" value={percent(metrics.winRate)} />
        <Metric title="Open Trades" value={String(metrics.openTrades)} />
        <Metric title="Avg APR" value={percent(metrics.avgApr)} />
      </div>

      <div style={{ display:'flex', flexWrap:'wrap', gap:10, marginBottom:20 }}>
        {['auth','dashboard','trades','ibkr','backup','setup'].map((k) => (
          <button key={k} onClick={() => setTab(k as any)} style={{ padding:'12px 16px', borderRadius:14, border:'1px solid #e2e8f0', background:tab===k?'#2563eb':'white', color:tab===k?'white':'#0f172a', fontWeight:700, cursor:'pointer' }}>{k === 'ibkr' ? 'IBKR Import' : k[0].toUpperCase()+k.slice(1)}</button>
        ))}
      </div>

      {tab === 'auth' && (
        <div style={{ display:'grid', gap:16, gridTemplateColumns:'repeat(auto-fit,minmax(320px,1fr))' }}>
          <Section title="Supabase connection" desc="Stored locally in this browser unless you use Vercel env vars.">
            <Field label="Supabase URL"><input value={config.url} onChange={(e) => setConfig({ ...config, url: e.target.value })} style={inputStyle} placeholder="https://your-project.supabase.co" /></Field>
            <Field label="Supabase anon key"><input value={config.anonKey} onChange={(e) => setConfig({ ...config, anonKey: e.target.value })} style={inputStyle} placeholder="eyJ..." /></Field>
            <div style={{ display:'flex', gap:10, flexWrap:'wrap' }}>
              <button style={buttonPrimary} onClick={() => { saveConfig(config); setMessage('Supabase config saved locally.'); setError(''); }}>Save config</button>
              <button style={buttonOutline} onClick={() => setConfig(readConfig())}>Reload config</button>
            </div>
          </Section>

          <Section title={session?.user ? 'Logged in' : authMode === 'signin' ? 'Sign in' : 'Create account'} desc={session?.user?.email || 'Email/password auth through Supabase.'}>
            {!session?.user ? (
              <>
                <div style={{ display:'flex', gap:10, marginBottom:14 }}>
                  <button style={authMode === 'signin' ? buttonPrimary : buttonOutline} onClick={() => setAuthMode('signin')}>Sign in</button>
                  <button style={authMode === 'signup' ? buttonPrimary : buttonOutline} onClick={() => setAuthMode('signup')}>Sign up</button>
                </div>
                <Field label="Email"><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} style={inputStyle} /></Field>
                <Field label="Password"><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} style={inputStyle} /></Field>
                <button style={buttonPrimary} disabled={loading} onClick={handleAuth}>{loading ? 'Working...' : authMode === 'signin' ? 'Sign in' : 'Create account'}</button>
              </>
            ) : (
              <div style={{ display:'grid', gap:12 }}>
                <div style={{ background:'#f1f5f9', padding:12, borderRadius:12, fontSize:14 }}>Signed in as <strong>{session.user.email}</strong></div>
                <div style={{ display:'flex', gap:10, flexWrap:'wrap' }}>
                  <button style={buttonPrimary} onClick={loadTrades}>{syncing ? 'Syncing...' : 'Sync now'}</button>
                  <button style={buttonOutline} onClick={signOut}>Sign out</button>
                </div>
              </div>
            )}
          </Section>
        </div>
      )}

      {tab === 'dashboard' && (
        <div style={{ display:'grid', gap:16 }}>
          <div style={{ display:'grid', gap:16, gridTemplateColumns:'repeat(auto-fit,minmax(320px,1fr))' }}>
            <Section title="Monthly P&L"><div style={{ height:300 }}><ResponsiveContainer><BarChart data={monthlyData}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="month" /><YAxis /><Tooltip /><Legend /><Bar dataKey="pnl" radius={[8,8,0,0]} /></BarChart></ResponsiveContainer></div></Section>
            <Section title="Trade Status Mix"><div style={{ height:300 }}><ResponsiveContainer><PieChart><Pie data={statusData} dataKey="value" nameKey="name" outerRadius={100} label>{statusData.map((_,i)=><Cell key={i} fill={COLORS[i%COLORS.length]} />)}</Pie><Tooltip /></PieChart></ResponsiveContainer></div></Section>
          </div>
          <Section title="Cumulative Equity Curve"><div style={{ height:320 }}><ResponsiveContainer><LineChart data={cumulativeData}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="date" /><YAxis /><Tooltip /><Line type="monotone" dataKey="cumulative" stroke="#2563eb" strokeWidth={3} dot={false} /></LineChart></ResponsiveContainer></div></Section>
        </div>
      )}

      {tab === 'trades' && (
        <div style={{ display:'grid', gap:16 }}>
          <Section title={editingId ? 'Edit trade' : 'Add trade'} desc="These records save to Supabase for the logged-in user.">
            <div style={{ display:'grid', gap:12, gridTemplateColumns:'repeat(auto-fit,minmax(180px,1fr))' }}>
              <Field label="Date"><input type="date" value={form.date} onChange={(e)=>setForm({...form,date:e.target.value})} style={inputStyle} /></Field>
              <Field label="Expiry"><input type="date" value={form.expiry_date} onChange={(e)=>setForm({...form,expiry_date:e.target.value})} style={inputStyle} /></Field>
              <Field label="Ticker"><input value={form.ticker} onChange={(e)=>setForm({...form,ticker:e.target.value})} style={inputStyle} /></Field>
              <Field label="Cycle ID"><input value={form.cycle_id} onChange={(e)=>setForm({...form,cycle_id:e.target.value})} style={inputStyle} /></Field>
              <Field label="Trade type"><select value={form.trade_type} onChange={(e)=>setForm({...form,trade_type:e.target.value})} style={inputStyle}><option>Cash-Secured Put</option><option>Covered Call</option><option>Share Sale</option><option>Share Buy</option><option>Roll</option></select></Field>
              <Field label="Strike"><input type="number" value={form.strike} onChange={(e)=>setForm({...form,strike:Number(e.target.value)})} style={inputStyle} /></Field>
              <Field label="Underlying price"><input type="number" value={form.underlying_price} onChange={(e)=>setForm({...form,underlying_price:Number(e.target.value)})} style={inputStyle} /></Field>
              <Field label="Premium"><input type="number" value={form.premium} onChange={(e)=>setForm({...form,premium:Number(e.target.value)})} style={inputStyle} /></Field>
              <Field label="Capital used"><input type="number" value={form.capital_used} onChange={(e)=>setForm({...form,capital_used:Number(e.target.value)})} style={inputStyle} /></Field>
              <Field label="Result P&L"><input type="number" value={form.result} onChange={(e)=>setForm({...form,result:Number(e.target.value)})} style={inputStyle} /></Field>
              <Field label="Days held"><input type="number" value={form.days_held} onChange={(e)=>setForm({...form,days_held:Number(e.target.value)})} style={inputStyle} /></Field>
              <Field label="Status"><select value={form.status} onChange={(e)=>setForm({...form,status:e.target.value})} style={inputStyle}><option>Open</option><option>Closed</option><option>Expired</option><option>Assigned</option><option>Imported</option></select></Field>
              <Field label="Shares assigned"><input type="number" value={form.shares_assigned} onChange={(e)=>setForm({...form,shares_assigned:Number(e.target.value)})} style={inputStyle} /></Field>
              <Field label="Shares held"><input type="number" value={form.shares_held} onChange={(e)=>setForm({...form,shares_held:Number(e.target.value)})} style={inputStyle} /></Field>
              <Field label="Average share cost"><input type="number" value={form.avg_share_cost} onChange={(e)=>setForm({...form,avg_share_cost:Number(e.target.value)})} style={inputStyle} /></Field>
            </div>
            <Field label="Notes"><textarea value={form.notes} onChange={(e)=>setForm({...form,notes:e.target.value})} style={{...inputStyle,minHeight:100}} /></Field>
            <div style={{ display:'flex', gap:10, justifyContent:'flex-end', flexWrap:'wrap' }}>
              <button style={buttonOutline} onClick={() => { setForm(blankForm); setEditingId(null); }}>Clear</button>
              <button style={buttonPrimary} onClick={saveTrade} disabled={loading || !session?.user}>{editingId ? 'Update trade' : 'Save trade'}</button>
            </div>
          </Section>

          <Section title="Trade log" desc={session?.user ? 'Cloud-synced records for the current user.' : 'Showing cached demo or imported data until you sign in.'}>
            <div style={{ overflowX:'auto' }}>
              <table style={tableStyle}><thead><tr>{['Date','Ticker','Cycle','Type','Premium','P&L','APR','Status','Action'].map((h)=><th key={h} style={thStyle}>{h}</th>)}</tr></thead><tbody>
                {trades.map((trade) => (
                  <tr key={trade.id}>
                    <td style={tdStyle}>{trade.date}</td>
                    <td style={tdStyle}><strong>{trade.ticker}</strong></td>
                    <td style={tdStyle}>{trade.cycle_id || '-'}</td>
                    <td style={tdStyle}>{trade.trade_type}</td>
                    <td style={tdStyle}>{currency(trade.premium)}</td>
                    <td style={{...tdStyle, color: trade.result >= 0 ? '#059669' : '#dc2626', fontWeight:700}}>{currency(trade.result)}</td>
                    <td style={tdStyle}>{percent(calcApr(trade))}</td>
                    <td style={tdStyle}><span style={{ background:'#e2e8f0', padding:'6px 10px', borderRadius:999 }}>{trade.status}</span></td>
                    <td style={tdStyle}><div style={{ display:'flex', gap:8 }}><button style={buttonOutlineSmall} onClick={() => editTrade(trade)}>Edit</button><button style={buttonGhostSmall} onClick={() => removeTrade(trade.id)}>Delete</button></div></td>
                  </tr>
                ))}
              </tbody></table>
            </div>
          </Section>
        </div>
      )}

      {tab === 'ibkr' && (
        <div style={{ display:'grid', gap:16, gridTemplateColumns:'repeat(auto-fit,minmax(320px,1fr))' }}>
          <Section title="IBKR Flex import" desc="Secure Vercel API route flow.">
            <Field label="Flex Query ID"><input value={flexQueryId} onChange={(e)=>setFlexQueryId(e.target.value)} style={inputStyle} placeholder="Activity Flex Query ID" /></Field>
            <Field label="Flex Web Service token"><input value={flexToken} onChange={(e)=>setFlexToken(e.target.value)} style={inputStyle} placeholder="Read-only IBKR Flex token" /></Field>
            <Field label="Import mode"><select value={importMode} onChange={(e)=>setImportMode(e.target.value as any)} style={inputStyle}><option value="merge">Merge with existing trades</option><option value="replace">Replace all my trades</option></select></Field>
            <div style={{ display:'flex', gap:10, flexWrap:'wrap' }}>
              <button style={buttonOutline} onClick={saveFlexConfig}>Save Flex config</button>
              <button style={buttonPrimary} onClick={runIbkrImport}>Import from IBKR</button>
            </div>
          </Section>
          <Section title="How this import works" desc="Vercel-ready architecture">
            <ol style={{ margin:0, paddingLeft:18, color:'#334155', lineHeight:1.8 }}>
              <li>Browser signs into Supabase.</li>
              <li>Browser calls <code>/api/ibkr-flex-import</code> on your Vercel app.</li>
              <li>Vercel route requests the IBKR Flex XML report.</li>
              <li>Vercel parses trades and upserts them into Supabase for the signed-in user.</li>
              <li>Browser refreshes from Supabase.</li>
            </ol>
          </Section>
        </div>
      )}

      {tab === 'backup' && (
        <div style={{ display:'grid', gap:16, gridTemplateColumns:'repeat(auto-fit,minmax(250px,1fr))' }}>
          <Section title="Export"><div style={{ display:'flex', gap:10, flexWrap:'wrap' }}><button style={buttonPrimary} onClick={exportJson}>Export JSON</button><button style={buttonOutline} onClick={exportCsv}>Export CSV</button></div></Section>
          <Section title="Import"><label style={{ ...buttonOutline, display:'inline-block', cursor:'pointer' }}>Import JSON<input type="file" accept="application/json" onChange={importJson} style={{ display:'none' }} /></label></Section>
          <Section title="Cache"><div style={{ display:'flex', gap:10, flexWrap:'wrap' }}><button style={buttonOutline} onClick={() => { setTrades(readCache()); setMessage('Loaded local cache.'); }}>Load cache</button><button style={buttonOutline} onClick={() => { saveCache(trades); setMessage('Saved current trades to cache.'); }}>Save cache</button></div></Section>
        </div>
      )}

      {tab === 'setup' && (
        <div style={{ display:'grid', gap:16 }}>
          <Section title="Supabase setup SQL" desc="Run this in the Supabase SQL editor before using the app."><pre style={preStyle}>{setupSql}</pre></Section>
          <Section title="Vercel env vars" desc="Set these in Project Settings → Environment Variables."><div style={{ lineHeight:1.9 }}><code>NEXT_PUBLIC_SUPABASE_URL</code><br/><code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code></div></Section>
          <Section title="API route file" desc="Create app/api/ibkr-flex-import/route.ts and paste this."><pre style={preStyle}>{routeCode}</pre></Section>
        </div>
      )}
    </main>
  );
}

function Metric({ title, value }: { title: string; value: string }) {
  return <div style={{ background:'white', border:'1px solid #e2e8f0', borderRadius:18, padding:20 }}><div style={{ color:'#64748b', fontSize:14 }}>{title}</div><div style={{ marginTop:8, fontSize:28, fontWeight:800 }}>{value}</div></div>;
}

function Section({ title, desc, children }: { title: string; desc?: string; children: React.ReactNode }) {
  return <section style={{ background:'white', border:'1px solid #e2e8f0', borderRadius:18, padding:20 }}><div style={{ fontSize:20, fontWeight:800 }}>{title}</div>{desc && <div style={{ color:'#64748b', marginTop:6, marginBottom:16 }}>{desc}</div>}<div style={{ display:'grid', gap:14 }}>{children}</div></section>;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div style={{ display:'grid', gap:8 }}><label style={{ fontSize:14, fontWeight:700 }}>{label}</label>{children}</div>;
}

function Notice({ tone, text }: { tone: 'ok'|'warn'|'error'; text: string }) {
  const bg = tone === 'ok' ? '#ecfdf5' : tone === 'warn' ? '#fffbeb' : '#fef2f2';
  const color = tone === 'ok' ? '#065f46' : tone === 'warn' ? '#92400e' : '#991b1b';
  const border = tone === 'ok' ? '#a7f3d0' : tone === 'warn' ? '#fcd34d' : '#fecaca';
  return <div style={{ background:bg, color, border:`1px solid ${border}`, padding:14, borderRadius:14, marginBottom:16 }}>{text}</div>;
}

const inputStyle: React.CSSProperties = { width:'100%', padding:'12px 14px', border:'1px solid #e2e8f0', borderRadius:12, background:'white' };
const buttonPrimary: React.CSSProperties = { background:'#2563eb', color:'white', border:'none', padding:'12px 16px', borderRadius:12, cursor:'pointer', fontWeight:700 };
const buttonOutline: React.CSSProperties = { background:'white', color:'#0f172a', border:'1px solid #cbd5e1', padding:'12px 16px', borderRadius:12, cursor:'pointer', fontWeight:700 };
const buttonOutlineSmall: React.CSSProperties = { background:'white', color:'#0f172a', border:'1px solid #cbd5e1', padding:'8px 10px', borderRadius:10, cursor:'pointer', fontWeight:700 };
const buttonGhostSmall: React.CSSProperties = { background:'#f8fafc', color:'#991b1b', border:'1px solid #fee2e2', padding:'8px 10px', borderRadius:10, cursor:'pointer', fontWeight:700 };
const tableStyle: React.CSSProperties = { width:'100%', borderCollapse:'collapse', minWidth:900 };
const thStyle: React.CSSProperties = { textAlign:'left', padding:'12px 10px', borderBottom:'1px solid #e2e8f0', color:'#64748b', fontSize:14 };
const tdStyle: React.CSSProperties = { textAlign:'left', padding:'12px 10px', borderBottom:'1px solid #e2e8f0', fontSize:14, verticalAlign:'top' };
const preStyle: React.CSSProperties = { overflowX:'auto', background:'#020617', color:'#e2e8f0', padding:16, borderRadius:14, fontSize:12, lineHeight:1.55 };
