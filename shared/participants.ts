/** Map coordinate for a wallet's net side. Spread the two edges so one-sided trades remain visible. */
export function walletMapSide(net: number, wallet: string) {
  let hash = 0;
  for (const char of wallet) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  const spread = ((Math.abs(hash) % 1000) / 1000 - 0.5) * 0.08;
  return Math.max(-1.05, Math.min(1.05, net + (Math.abs(net) > 0.98 ? spread : 0)));
}
