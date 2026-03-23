// POST /webhook/payt — recebe webhooks da Payt e armazena em memória
// Em produção, troque por banco de dados (Redis, Supabase, etc.)

// Store em memória (reseta a cada cold start — suficiente para MVP)
// Para persistência real, use Vercel KV, Upstash Redis ou Supabase
if (!globalThis.__paytVendas) {
  globalThis.__paytVendas = [];
}

export default function handler(req, res) {
  // CORS
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido. Use POST.' });
  }

  try {
    const payload = req.body;

    if (!payload || typeof payload !== 'object') {
      return res.status(400).json({ error: 'Payload inválido' });
    }

    const venda = {
      id: payload.id || payload.transaction_id || payload.order_id || ('payt-' + Date.now()),
      data: payload.created_at || payload.date || payload.data || new Date().toISOString(),
      nome: payload.customer?.name || payload.nome || payload.buyer_name || '—',
      email: payload.customer?.email || payload.email || payload.buyer_email || '—',
      produto: payload.product?.name || payload.produto || payload.product_name || '—',
      valor: parseFloat(payload.amount || payload.valor || payload.price || 0),
      pagamento: normalizePagamento(payload.payment_method || payload.pagamento || payload.method || ''),
      status: normalizeStatus(payload.status || payload.transaction_status || ''),
      recebido_em: new Date().toISOString(),
      raw: payload,
    };

    // Evita duplicatas
    const idx = globalThis.__paytVendas.findIndex(v => v.id === venda.id);
    if (idx >= 0) {
      globalThis.__paytVendas[idx] = venda;
    } else {
      globalThis.__paytVendas.unshift(venda);
    }

    // Limita a 5000 registros em memória
    if (globalThis.__paytVendas.length > 5000) {
      globalThis.__paytVendas = globalThis.__paytVendas.slice(0, 5000);
    }

    console.log(`[WEBHOOK] Venda recebida: ${venda.id} — ${venda.nome} — R$${venda.valor}`);

    return res.status(200).json({
      success: true,
      message: 'Venda registrada com sucesso',
      venda: { id: venda.id, nome: venda.nome, valor: venda.valor, status: venda.status },
    });
  } catch (err) {
    console.error('[WEBHOOK] Erro:', err);
    return res.status(500).json({ error: 'Erro interno ao processar webhook' });
  }
}

function normalizePagamento(p) {
  p = (p || '').toLowerCase();
  if (p.includes('pix')) return 'Pix';
  if (p.includes('credit') || p.includes('cartao') || p.includes('cartão') || p.includes('card')) return 'Cartão de crédito';
  if (p.includes('debit')) return 'Cartão de débito';
  if (p.includes('boleto')) return 'Boleto';
  return p || '—';
}

function normalizeStatus(s) {
  s = (s || '').toLowerCase();
  if (['paid', 'approved', 'aprovada', 'aprovado', 'captured', 'complete', 'completed'].some(x => s.includes(x))) return 'aprovada';
  if (['refunded', 'refund', 'reembolsada', 'reembolsado', 'reversed'].some(x => s.includes(x))) return 'reembolsada';
  if (['chargeback', 'dispute'].some(x => s.includes(x))) return 'chargeback';
  if (['canceled', 'cancelled', 'cancelada', 'cancelado'].some(x => s.includes(x))) return 'cancelada';
  if (['pending', 'pendente', 'waiting', 'processing'].some(x => s.includes(x))) return 'pendente';
  return s || 'pendente';
}
