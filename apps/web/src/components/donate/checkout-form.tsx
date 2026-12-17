import { useEffect, useRef } from "react";
import { buttonClass, Note } from "@/components/fields";
import { isPaymentAction, isStripeCheckout, providerLabel, type CheckoutDraft } from "@/lib/payment";
import { formatTwd } from "@/lib/money";

const submitted = new Set<string>();

export function CheckoutForm({ draft }: { draft: CheckoutDraft }) {
  const formRef = useRef<HTMLFormElement>(null);
  const stripe = isStripeCheckout(draft.action);
  const allowed = stripe || isPaymentAction(draft.action);
  const provider = providerLabel[draft.providerId] ?? "付款頁";

  useEffect(() => {
    if (!allowed || submitted.has(draft.donationId)) return;
    submitted.add(draft.donationId);
    if (stripe) {
      window.location.assign(draft.action);
      return;
    }
    formRef.current?.requestSubmit();
  }, [allowed, stripe, draft.action, draft.donationId]);

  if (!allowed) {
    return <Note tone="danger">付款網址不在允許的金流，已停止送出。</Note>;
  }

  if (stripe) {
    return (
      <div className="s4n-fields">
        <p className="ts-text is-description">
          {formatTwd(draft.amountMinor)}，接下來前往 Stripe。金額來自伺服器上的訂單。
        </p>
        <button
          type="button"
          className={buttonClass({ tone: "accent", size: "large", fluid: true, icon: "start" })}
          onClick={() => window.location.assign(draft.action)}
        >
          <span className="ts-icon is-credit-card-icon" aria-hidden="true" />
          前往付款
        </button>
        <p className="ts-text is-description">如果沒有自動前往，請按按鈕。</p>
      </div>
    );
  }

  return (
    <form ref={formRef} method="post" action={draft.action} acceptCharset="UTF-8" className="s4n-fields">
      {Object.entries(draft.fields).map(([key, value]) => (
        <input key={key} type="hidden" name={key} value={value} />
      ))}
      <p className="ts-text is-description">
        {formatTwd(draft.amountMinor)}，接下來前往{provider}。金額來自伺服器上的訂單。
      </p>
      <button type="submit" className={buttonClass({ tone: "accent", size: "large", fluid: true, icon: "start" })}>
        <span className="ts-icon is-credit-card-icon" aria-hidden="true" />
        前往付款
      </button>
      <p className="ts-text is-description">如果沒有自動前往，請按按鈕。</p>
    </form>
  );
}
