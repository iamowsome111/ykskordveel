import { createClient } from '@supabase/supabase-js';
import { XMLParser } from 'fast-xml-parser';

export async function POST(req: Request) {
  try {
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
    if (!refCode) {
      return Response.json({ error: 'Could not get IBKR reference code', raw: sendXml }, { status: 400 });
    }

    const getUrl = 'https://ndcdyn.interactivebrokers.com/AccountManagement/FlexWebService/GetStatement?t=' + encodeURIComponent(flexToken) + '&q=' + encodeURIComponent(refCode) + '&v=3';

    let statementXml = '';
    for (let i = 0; i < 10; i++) {
      const res = await fetch(getUrl, { headers: { 'User-Agent': ua } });
      statementXml = await res.text();
      if (!statementXml.includes('Statement generation in progress')) break;
      await new Promise((r) => setTimeout(r, 1500));
    }

    const statementObj = parser.parse(statementXml);
    const rawTrades = statementObj?.FlexQueryResponse?.FlexStatements?.FlexStatement?.Trades?.Trade || [];
    const rows = Array.isArray(rawTrades) ? rawTrades : [rawTrades];

    const mapped = rows.filter(Boolean).map((row: any) => ({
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
      updated_at: new Date().toISOString(),
    }));

    if (importMode === 'replace') {
      await supabase.from('trades').delete().eq('user_id', userData.user.id);
    }

    const { error: upsertError } = await supabase.from('trades').upsert(mapped);
    if (upsertError) {
      return Response.json({ error: upsertError.message }, { status: 400 });
    }

    return Response.json({ importedCount: mapped.length });
  } catch (error: any) {
    return Response.json({ error: error?.message || 'Unexpected import error' }, { status: 500 });
  }
}
