/**
 * Packet codes printed as QR on each sealed packet. The code is opaque: no customer name,
 * mobile or ID on the label (the old loan QR carried them as plain text).
 */
export function packetCode(branchCode: string, n: number): string {
  const b = branchCode.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10) || 'BR';
  return `PKT-${b}-${String(n).padStart(6, '0')}`;
}

export const PACKET_CODE_RE = /^PKT-[A-Z0-9]{1,10}-\d{6,}$/;

export type ScanTarget = { code: string } | { receiptNo: number } | null;

/**
 * What a scan or typed text points at: a packet code (also inside a URL), an old loan QR
 * ("Receipt: 123", kept readable for one release) or a bare receipt number.
 */
export function parseScan(raw: string): ScanTarget {
  const text = raw.trim().toUpperCase();
  if (!text) return null;
  const m = /PKT-[A-Z0-9]{1,10}-\d{6,}/.exec(text);
  if (m) return { code: m[0] };
  const legacy = /RECEIPT:\s*(\d+)/.exec(text);
  if (legacy) return { receiptNo: Number(legacy[1]) };
  if (/^\d{1,12}$/.test(text)) return { receiptNo: Number(text) };
  return null;
}

export type PacketStatus = 'in_vault' | 'at_bank' | 'release_pending' | 'released' | 'auction_hold' | 'auctioned';

/** Packets that should physically be in the vault during a stock check. */
export const IN_VAULT_STATUSES: PacketStatus[] = ['in_vault', 'release_pending', 'auction_hold'];

export interface CheckPacket {
  code: string;
  receiptNo: number;
  lockerNo: string | null;
}
export interface CheckScan {
  code: string;
  lockerNo: string | null;
}

/** Pure: compare the scans of a stock check with the packets expected in the vault. */
export function diffStockCheck(expected: CheckPacket[], scans: CheckScan[], knownElsewhere: Map<string, string> = new Map()) {
  const byCode = new Map(expected.map((p) => [p.code, p]));
  const seen = new Set<string>();
  const extra: { code: string; lockerNo: string | null; reason: string }[] = [];
  const wrongLocker: { code: string; receiptNo: number; expected: string | null; found: string | null }[] = [];
  for (const s of scans) {
    if (seen.has(s.code)) continue;
    seen.add(s.code);
    const p = byCode.get(s.code);
    if (!p) {
      extra.push({ code: s.code, lockerNo: s.lockerNo, reason: knownElsewhere.get(s.code) ?? 'unknown' });
      continue;
    }
    const norm = (v: string | null) => (v ?? '').trim().toUpperCase();
    if (s.lockerNo && p.lockerNo && norm(s.lockerNo) !== norm(p.lockerNo)) {
      wrongLocker.push({ code: p.code, receiptNo: p.receiptNo, expected: p.lockerNo, found: s.lockerNo });
    }
  }
  const missing = expected.filter((p) => !seen.has(p.code));
  return { expected: expected.length, found: expected.length - missing.length, missing, extra, wrongLocker };
}
