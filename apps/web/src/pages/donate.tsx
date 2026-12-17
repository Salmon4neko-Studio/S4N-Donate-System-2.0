import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { DonateForm, type DonateMethod } from "@/components/donate/donate-form";
import { DonateCanvas } from "@/components/donate/donate-frame";
import { Note } from "@/components/fields";
import { ApiError, api } from "@/lib/api";
import {
  DEFAULT_ACCENT,
  DEFAULT_DOCUMENT_TITLE,
  DEFAULT_DONATE_BIO,
  DEFAULT_DONATE_TITLE,
  DEFAULT_PRESETS,
  accentForeground,
  donateDocumentTitle,
  type DonateLook,
  type SocialLink,
} from "@/lib/donate-page";
import { isStripeCheckout, saveCheckout } from "@/lib/payment";

interface DonatePagePayload {
  title: string;
  siteName: string | null;
  bio: string;
  accentColor: string;
  accentText: "#ffffff" | "#1a1512";
  background: DonateLook["background"];
  bannerUrl: string | null;
  avatarUrl: string | null;
  socialLinks: SocialLink[];
  presetAmounts: number[];
}

interface DonateOptions {
  currency: "TWD";
  minAmount: number;
  maxAmount: number;
  methods: DonateMethod[];
  page?: DonatePagePayload;
}

interface CheckoutResponse {
  donationId: string;
  amountMinor: number;
  currency: string;
  providerId: string;
  checkout: { action: string; fields: Record<string, string> };
}

export function DonatePage() {
  const navigate = useNavigate();
  const [options, setOptions] = useState<DonateOptions | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [amount, setAmount] = useState(100);
  const [pluginId, setPluginId] = useState("");
  const [donorName, setDonorName] = useState("");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    api<DonateOptions>("/api/donate/options", { signal: controller.signal })
      .then((body) => {
        setLoadError(false);
        setOptions(body);
        setPluginId((current) => body.methods.find((method) => method.id === current)?.id ?? body.methods[0]?.id ?? "");
        setAmount((current) => (current >= body.minAmount && current <= body.maxAmount ? current : body.minAmount));
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setLoadError(true);
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (options === null) return;
    syncDonateDocument(options.page?.siteName ?? null);
    return () => syncDonateDocument(null);
  }, [options]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (options === null || pluginId === "") return;
    setPending(true);
    setNote(null);
    try {
      const body = await api<CheckoutResponse>("/api/donations", {
        method: "POST",
        body: JSON.stringify({
          pluginId,
          amountMinor: amount,
          currency: "TWD",
          donorName,
          message,
        }),
      });
      if (isStripeCheckout(body.checkout.action)) {
        window.location.assign(body.checkout.action);
        return;
      }
      saveCheckout({
        donationId: body.donationId,
        amountMinor: body.amountMinor,
        currency: body.currency,
        providerId: body.providerId,
        action: body.checkout.action,
        fields: body.checkout.fields,
      });
      navigate("/donate/checkout");
    } catch (error) {
      setNote(donateError(error));
      setPending(false);
    }
  }

  const look = options === null ? null : lookFromOptions(options);

  return (
    <DonateCanvas look={look ?? fallbackLook()} variant="page">
      {loadError ? <Note tone="danger">無法連上核心 API。</Note> : null}
      {options === null && !loadError ? <p className="ts-text is-description">正在讀取付款方式…</p> : null}
      {options !== null ? (
        <DonateForm
          min={options.minAmount}
          max={options.maxAmount}
          presets={options.page?.presetAmounts ?? DEFAULT_PRESETS}
          methods={options.methods}
          amount={amount}
          pluginId={pluginId}
          donorName={donorName}
          message={message}
          pending={pending}
          note={note}
          onAmount={setAmount}
          onPlugin={setPluginId}
          onDonorName={setDonorName}
          onMessage={setMessage}
          onSubmit={onSubmit}
        />
      ) : null}
    </DonateCanvas>
  );
}

function lookFromOptions(options: DonateOptions): DonateLook {
  const page = options.page;
  if (page === undefined) return fallbackLook();
  return {
    title: page.title,
    bio: page.bio,
    accentColor: page.accentColor,
    accentText: page.accentText,
    background: page.background,
    bannerUrl: page.bannerUrl,
    avatarUrl: page.avatarUrl,
    socialLinks: page.socialLinks,
  };
}

function fallbackLook(): DonateLook {
  return {
    title: DEFAULT_DONATE_TITLE,
    bio: DEFAULT_DONATE_BIO,
    accentColor: DEFAULT_ACCENT,
    accentText: accentForeground(DEFAULT_ACCENT),
    background: { kind: "theme" },
    bannerUrl: null,
    avatarUrl: null,
    socialLinks: [],
  };
}

function syncDonateDocument(siteName: string | null): void {
  const title = donateDocumentTitle(siteName);
  document.title = title;
  if (siteName !== null && siteName.trim() !== "") {
    setMetaProperty("og:site_name", title);
    setMetaProperty("og:title", title);
    return;
  }
  document.head.querySelector('meta[property="og:site_name"]')?.remove();
  document.head.querySelector('meta[property="og:title"]')?.remove();
  document.title = DEFAULT_DOCUMENT_TITLE;
}

function setMetaProperty(property: string, content: string): void {
  const selector = `meta[property="${property}"]`;
  let element = document.head.querySelector(selector);
  if (!(element instanceof HTMLMetaElement)) {
    element = document.createElement("meta");
    element.setAttribute("property", property);
    document.head.append(element);
  }
  element.setAttribute("content", content);
}

function donateError(error: unknown): string {
  if (!(error instanceof ApiError) || error.status === 0) return "無法連上核心 API。";
  if (error.status === 422 && isMessageBody(error.body)) return error.body.message;
  if (error.status === 422 && isIssueBody(error.body)) return `這筆資料不完整：${error.body.issues.join("、")}`;
  if (error.status === 422) return "這個付款方式還沒有開放。";
  return "訂單沒有建立。";
}

function isMessageBody(value: unknown): value is { message: string } {
  if (typeof value !== "object" || value === null || !("message" in value)) return false;
  const message = value.message;
  return typeof message === "string" && message.length > 0 && message.length <= 200;
}

function isIssueBody(value: unknown): value is { issues: string[] } {
  if (typeof value !== "object" || value === null || !("issues" in value)) return false;
  const issues = value.issues;
  return Array.isArray(issues) && issues.every((issue) => typeof issue === "string");
}
