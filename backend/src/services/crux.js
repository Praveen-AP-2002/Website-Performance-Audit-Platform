import axios from 'axios';

const metrics = [
  'largest_contentful_paint',
  'interaction_to_next_paint',
  'cumulative_layout_shift',
  'first_contentful_paint',
  'experimental_time_to_first_byte'
];
const originCache = new Map();
let serviceUnavailableUntil = 0;

async function queryRecord(target, formFactor, signal) {
  const key = process.env.CRUX_API_KEY?.trim() || process.env.PSI_API_KEY?.trim();
  if (!key || Date.now() < serviceUnavailableUntil) return { status: 'unavailable' };
  try {
    const { data } = await axios.post('https://chromeuxreport.googleapis.com/v1/records:queryRecord',
      { ...target, formFactor, metrics },
      { params: { key }, maxRedirects: 0, timeout: 4500, signal }
    );
    return data?.record ? { status: 'available', record: data.record } : { status: 'no-data' };
  } catch (error) {
    const status = error.response?.status;
    if (status === 404) return { status: 'no-data' };
    if ([401, 403, 429].includes(status)) serviceUnavailableUntil = Date.now() + 60000;
    return { status: 'unavailable' };
  }
}

function getOrigin(origin, formFactor) {
  const id = `${formFactor} ${origin}`;
  const cached = originCache.get(id);
  if (cached?.expires > Date.now()) return cached.result;
  if (originCache.size >= 128) originCache.delete(originCache.keys().next().value);

  const result = queryRecord({ origin }, formFactor).then(value => {
    if (value.status === 'unavailable' && originCache.get(id)?.result === result) originCache.delete(id);
    return value;
  });
  originCache.set(id, { result, expires: Date.now() + 60 * 60 * 1000 });
  return result;
}

export async function readFieldData(url, strategy, signal) {
  const parsed = new URL(url);
  parsed.hash = '';
  const formFactor = strategy === 'mobile' ? 'PHONE' : 'DESKTOP';
  const page = await queryRecord({ url: parsed.href }, formFactor, signal);
  signal?.throwIfAborted();
  if (page.status === 'unavailable') return { status: 'unavailable', page: null, origin: null };

  const origin = await getOrigin(parsed.origin, formFactor);
  return {
    status: page.status === 'available' || origin.status === 'available' ? 'available' :
      origin.status === 'unavailable' ? 'unavailable' : 'no-data',
    page: page.record ?? null,
    origin: origin.record ?? null,
    originStatus: origin.status
  };
}
