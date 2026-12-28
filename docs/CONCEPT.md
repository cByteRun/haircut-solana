# Concept

**Haircut shows what a Solana token really sells for.** The haircut is the part of a sale that does not come back, because the sale moves the price of its own pool.

## The problem

The price on a chart holds only for a tiny sale. A real one empties part of the pool, and a pool can drain while the chart looks calm. Holders find out when they sell.

This is the normal case for new tokens. CoinGecko Research studied 18.67 million Pump.fun tokens created between January 14, 2024 and June 18, 2026: 68.67% last traded on the day they were created ([source](https://www.coingecko.com/research/publications/average-lifespan-of-pumpfun-tokens)).

## The question

*Can you sell it before the liquidity is gone?*

One action answers it: pick a token. The screen shows the dollars a $1,000 sale returns, the haircut in percent, and the same reading about six hours earlier.

## The value

| For | Before | With Haircut |
| --- | --- | --- |
| A holder | Sees a balance and takes it for money | Sees the dollars that come back, for one token or the whole wallet |
| A writer or community member | Has a feeling that a token is a trap | Has one number to post, with its time, source and transactions |

The word does part of the work. In finance a haircut is the cut taken from the stated value of an asset. "$BALL, 37% haircut" is easy to compare and to post, and it accuses no one.

## The path

| Step | Question | What the reader gets |
| --- | --- | --- |
| Landing | Can you guess what comes back? | A bet on up to five real tokens, one of them established. The coin is cut to the estimate, and the average miss is a score to share. Below: why it happens in one pool, then every pool of the study |
| Explore Cases | How bad can it get? | The main question and a search, for a reader who skipped the landing page. Then real tokens where the same sale lost the most in six hours |
| Token Case | What if I sell this one? | Dollars back, the haircut, the change in six hours, the rank among active pools and the transactions behind it |
| Wallet Exposure | What is my wallet worth in cash? | Dollars back per position and in total |

Before adding anything, ask whether it helps a holder see what a sale returns. If not, leave it out. There is no sidebar, feed or screener.

## The promises

- **An estimate, called an estimate.** It comes from the reported pool reserve, before fees and routing. A swap aggregator gives the executable price.
- **Missing stays missing.** Without an input the screen says unavailable, never zero or a guess.
- **No forecast.** Forward tests did not support that Zombie or Declining tokens fade more often than Alive ones within 24 to 48 hours. Healthy describes the pool now, never the token, its team or its price.
- **No accusation.** Wallets are grouped by what they traded. Roles, intent and manipulation are never inferred.
- **Nothing to sign.** Wallet Exposure reads a public address and keeps nothing.

## The look

A sale splits in two, and every visual says that and nothing else. Solid blue comes back, red stripes are the haircut. The logo, the bar and the coin on the landing page are the same picture, and the dollar value always stands next to it. Motion means a cut; it never loops, and with reduced motion each scene shows its final state. Colors carry a word or an icon beside them, and both themes keep readable contrast. The tokens are in [globals.css](../web/src/styles/globals.css).

## Where it comes from

Haircut was split out of [Token Pulse](https://github.com/cByteRun/coingecko-long-tail-analytics), a research lab on how Solana tokens live and die, on December 28, 2026. It keeps the collector, the state rules and the pool evidence. The sale estimate, the verdicts, the baseline of active pools, the screens and the design are its own. Research stays in Token Pulse.
