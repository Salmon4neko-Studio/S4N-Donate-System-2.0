import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Link } from "react-router";
import { DonateCanvas } from "@/components/donate/donate-frame";
import { buttonClass, choiceClass, Field, Hint, Note, TextArea, TextInput } from "@/components/fields";
import { ApiError, api } from "@/lib/api";
import {
  lookFromEditor,
  SOCIAL_PLATFORMS,
  type BackgroundKind,
  type DonatePageEditor,
  type SocialLink,
  type SocialPlatform,
} from "@/lib/donate-page";
import { normalizeHexColor } from "s4n-donate-system-2.0-plugin-sdk";

type Slot = "banner" | "avatar" | "background";

export function DonateSettingsPage() {
  const [draft, setDraft] = useState<DonatePageEditor | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [pending, setPending] = useState(false);
  const [uploading, setUploading] = useState<Slot | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [presetDraft, setPresetDraft] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    api<DonatePageEditor>("/api/donate/page", { signal: controller.signal })
      .then((editor) => {
        setLoadError(false);
        setDraft(editor);
      })
      .catch((caught: unknown) => {
        if (caught instanceof DOMException && caught.name === "AbortError") return;
        setLoadError(true);
      });
    return () => controller.abort();
  }, []);

  function patch(partial: Partial<DonatePageEditor>) {
    setDraft((current) => (current === null ? current : { ...current, ...partial }));
    setNotice(null);
  }

  async function onSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (draft === null) return;
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await api<DonatePageEditor>("/api/donate/page", {
        method: "PUT",
        body: JSON.stringify({
          title: draft.title,
          siteName: draft.siteName,
          bio: draft.bio,
          accentColor: draft.accentColor,
          backgroundKind: draft.backgroundKind,
          backgroundColor: draft.backgroundKind === "color" ? draft.backgroundColor || "#f3eee6" : draft.backgroundColor,
          socialLinks: draft.socialLinks,
          presetAmounts: draft.presetAmounts,
          minAmount: draft.minAmount,
        }),
      });
      setDraft(saved);
      setNotice("已儲存。公開贊助頁會用這一份。");
    } catch (caught) {
      setError(settingsError(caught));
    } finally {
      setPending(false);
    }
  }

  async function upload(slot: Slot, file: File) {
    setUploading(slot);
    setError(null);
    setNotice(null);
    const body = new FormData();
    body.append("file", file);
    try {
      const response = await fetch(`/api/donate/assets/${slot}`, { method: "POST", credentials: "include", body });
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        setError(messageFrom(payload) ?? "圖片沒有上傳。");
        return;
      }
      if (!isEditor(payload)) {
        setError("圖片沒有上傳。");
        return;
      }
      setDraft((current) => (current === null ? payload : { ...current, ...imageFields(payload) }));
      setNotice(slot === "background" ? "已上傳背景。公開頁會改用這張圖。" : "已上傳。公開頁會立刻換上。");
    } catch {
      setError("圖片沒有上傳。");
    } finally {
      setUploading(null);
    }
  }

  async function remove(slot: Slot) {
    setUploading(slot);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(`/api/donate/assets/${slot}`, { method: "DELETE", credentials: "include" });
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok || !isEditor(payload)) {
        setError("圖片沒有移除。");
        return;
      }
      setDraft((current) => (current === null ? payload : { ...current, ...imageFields(payload) }));
      setNotice("已移除圖片。");
    } catch {
      setError("圖片沒有移除。");
    } finally {
      setUploading(null);
    }
  }

  function addPreset() {
    if (draft === null) return;
    const amount = Number(presetDraft);
    if (!Number.isInteger(amount) || amount < draft.minAmount || amount > draft.ceiling) {
      setError(`預設金額要是 ${draft.minAmount} 到 ${draft.ceiling} 之間的整數。`);
      return;
    }
    if (draft.presetAmounts.includes(amount)) {
      setPresetDraft("");
      return;
    }
    if (draft.presetAmounts.length >= 6) {
      setError("預設金額最多 6 個。");
      return;
    }
    patch({ presetAmounts: [...draft.presetAmounts, amount].sort((left, right) => left - right) });
    setPresetDraft("");
    setError(null);
  }

  const busy = pending || uploading !== null;
  const look = draft === null ? null : lookFromEditor(draft);

  return (
    <div className="s4n-stack is-loose">
      <header className="s4n-intro">
        <p className="s4n-kicker">贊助頁</p>
        <h1 className="ts-header is-huge">贊助頁</h1>
        <p className="ts-text is-description s4n-lede">
          改公開頁的橫幅、顏色、介紹與金額。沒有儲存過的站會維持原本的標題、說明與預設金額。
          <Link to="/donate" className="ts-text is-link" target="_blank" rel="noopener noreferrer">
            開啟贊助頁
          </Link>
        </p>
      </header>

      {loadError ? <Note tone="danger">讀不到贊助頁設定。</Note> : null}
      {draft === null && !loadError ? <p className="ts-text is-description">正在讀取贊助頁…</p> : null}

      {draft !== null && look !== null ? (
        <section className="ts-box is-raised">
          <div className="ts-content is-padded s4n-alert-settings">
            <form onSubmit={(event) => void onSave(event)} className="s4n-fields">
              <section className="s4n-fields" aria-label="頁首">
                <h2 className="ts-header">頁首橫幅與頭像</h2>
                <Hint>PNG、JPEG 或 WebP。橫幅最大 5 MB，頭像最大 2 MB。不接受 SVG 與 GIF。上傳後立刻換上，也可以移除。</Hint>
                <ImageSlot
                  kind="banner"
                  label="橫幅"
                  hint="橫幅建議 1500×500。"
                  url={draft.bannerUrl}
                  pending={uploading === "banner"}
                  disabled={busy}
                  onFile={(file) => void upload("banner", file)}
                  onRemove={() => void remove("banner")}
                />
                <ImageSlot
                  kind="avatar"
                  label="頭像"
                  hint="頭像建議正方形 512×512 以上。"
                  url={draft.avatarUrl}
                  pending={uploading === "avatar"}
                  disabled={busy}
                  onFile={(file) => void upload("avatar", file)}
                  onRemove={() => void remove("avatar")}
                />
              </section>

              <section className="s4n-fields" aria-label="外觀">
                <h2 className="ts-header">主題色與背景</h2>
                <Field id="accent" label="主題色" hint={<Hint>預設 #F28500，按鈕文字維持白色。其他顏色會依對比改用白或深色字。</Hint>}>
                  <div className="s4n-color-row">
                    <input
                      type="color"
                      aria-label="主題色色票"
                      value={normalizeHexColor(draft.accentColor) ?? "#f28500"}
                      onChange={(event) => patch({ accentColor: event.target.value })}
                    />
                    <TextInput
                      id="accent"
                      spellCheck={false}
                      maxLength={7}
                      value={draft.accentColor}
                      onChange={(event) => patch({ accentColor: event.target.value })}
                    />
                  </div>
                </Field>
                <fieldset className="ts-fieldset">
                  <legend>背景</legend>
                  <div className="s4n-choices">
                    <BackgroundChoice kind="theme" current={draft.backgroundKind} onPick={(backgroundKind) => patch({ backgroundKind })} label="預設" />
                    <BackgroundChoice kind="color" current={draft.backgroundKind} onPick={(backgroundKind) => patch({ backgroundKind, backgroundColor: draft.backgroundColor || "#f3eee6" })} label="純色" />
                    <BackgroundChoice kind="image" current={draft.backgroundKind} onPick={(backgroundKind) => patch({ backgroundKind })} label="圖片" />
                  </div>
                </fieldset>
                {draft.backgroundKind === "color" ? (
                  <Field id="background-color" label="背景色">
                    <div className="s4n-color-row">
                      <input
                        type="color"
                        aria-label="背景色色票"
                        value={normalizeHexColor(draft.backgroundColor) ?? "#f3eee6"}
                        onChange={(event) => patch({ backgroundColor: event.target.value })}
                      />
                      <TextInput
                        id="background-color"
                        spellCheck={false}
                        maxLength={7}
                        value={draft.backgroundColor}
                        onChange={(event) => patch({ backgroundColor: event.target.value })}
                      />
                    </div>
                  </Field>
                ) : null}
                {draft.backgroundKind === "image" ? (
                  <ImageSlot
                    kind="background"
                    label="背景圖"
                    hint="背景建議 1920×1080。"
                    url={draft.backgroundUrl}
                    pending={uploading === "background"}
                    disabled={busy}
                    onFile={(file) => void upload("background", file)}
                    onRemove={() => void remove("background")}
                  />
                ) : null}
              </section>

              <section className="s4n-fields" aria-label="介紹">
                <h2 className="ts-header">標題、簡介與社群連結</h2>
                <Field
                  id="page-site-name"
                  label="網站名稱"
                  hint={<Hint>選填，最多 60 字。公開贊助頁的瀏覽器分頁標題，以及分享時的網站名稱。留空則用「S4N 捐款系統」。</Hint>}
                >
                  <TextInput
                    id="page-site-name"
                    maxLength={60}
                    value={draft.siteName}
                    onChange={(event) => patch({ siteName: event.target.value })}
                  />
                </Field>
                <Field id="page-title" label="標題">
                  <TextInput id="page-title" maxLength={60} value={draft.title} onChange={(event) => patch({ title: event.target.value })} required />
                </Field>
                <Field id="page-bio" label="簡介" hint={<Hint>純文字，最多 400 字。換行會留著，不會變成 HTML。</Hint>}>
                  <TextArea id="page-bio" maxLength={400} rows={5} value={draft.bio} onChange={(event) => patch({ bio: event.target.value })} />
                </Field>
                <div className="s4n-fields">
                  {draft.socialLinks.map((link, index) => (
                    <fieldset key={index} className="ts-fieldset s4n-fields">
                      <legend>連結 {index + 1}</legend>
                      <Field id={`social-platform-${index}`} label="平台">
                        <div className="ts-select is-fluid">
                          <select
                            id={`social-platform-${index}`}
                            value={link.platform}
                            onChange={(event) => updateLink(index, { platform: event.target.value as SocialPlatform })}
                          >
                            {SOCIAL_PLATFORMS.map((platform) => (
                              <option key={platform.id} value={platform.id}>
                                {platform.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </Field>
                      <Field id={`social-label-${index}`} label="顯示文字">
                        <TextInput
                          id={`social-label-${index}`}
                          maxLength={24}
                          value={link.label}
                          onChange={(event) => updateLink(index, { label: event.target.value })}
                        />
                      </Field>
                      <Field id={`social-url-${index}`} label="網址" hint={<Hint>只能是 https。</Hint>}>
                        <TextInput
                          id={`social-url-${index}`}
                          inputMode="url"
                          maxLength={300}
                          value={link.url}
                          onChange={(event) => updateLink(index, { url: event.target.value })}
                          placeholder="https://"
                        />
                      </Field>
                      <button type="button" className={buttonClass({ variant: "outlined", size: "small" })} onClick={() => removeLink(index)}>
                        移除連結
                      </button>
                    </fieldset>
                  ))}
                  <button
                    type="button"
                    className={buttonClass({ variant: "outlined" })}
                    disabled={draft.socialLinks.length >= 8}
                    onClick={addLink}
                  >
                    新增連結
                  </button>
                </div>
              </section>

              <section className="s4n-fields" aria-label="金額">
                <h2 className="ts-header">預設金額與最低金額</h2>
                <Field
                  id="min-amount"
                  label="最低金額（新台幣）"
                  hint={<Hint>不可低於金流下限 {draft.floor} 元，也不可高於 {draft.ceiling} 元。建立訂單時伺服器會再檢查一次。</Hint>}
                >
                  <TextInput
                    id="min-amount"
                    type="number"
                    min={draft.floor}
                    max={draft.ceiling}
                    step={1}
                    value={draft.minAmount}
                    onChange={(event) => patch({ minAmount: Number(event.target.value) })}
                    required
                  />
                </Field>
                <div className="s4n-choices">
                  {draft.presetAmounts.map((amount) => (
                    <button key={amount} type="button" className={buttonClass({ variant: "outlined", size: "small" })} onClick={() => patch({ presetAmounts: draft.presetAmounts.filter((item) => item !== amount) })}>
                      {amount} 元，移除
                    </button>
                  ))}
                </div>
                <Field id="preset-amount" label="加入預設金額" hint={<Hint>最多 6 個正整數。</Hint>}>
                  <div className="s4n-datetime-row">
                    <TextInput
                      id="preset-amount"
                      type="number"
                      min={draft.minAmount}
                      max={draft.ceiling}
                      step={1}
                      value={presetDraft}
                      onChange={(event) => setPresetDraft(event.target.value)}
                    />
                    <button type="button" className={buttonClass({ variant: "outlined" })} onClick={addPreset} disabled={draft.presetAmounts.length >= 6}>
                      加入
                    </button>
                  </div>
                </Field>
              </section>

              <div className="s4n-choices">
                <button type="submit" className={buttonClass({ tone: "accent", icon: "start", loading: pending })} disabled={busy}>
                  <span className="ts-icon is-check-icon" aria-hidden="true" />
                  {pending ? "儲存中…" : "儲存設定"}
                </button>
              </div>
              {notice ? <Note>{notice}</Note> : null}
              {error ? <Note tone="danger">{error}</Note> : null}
            </form>

            <DonateCanvas look={look} variant="preview">
              <div className="s4n-fields">
                <p className="ts-text is-label">即時預覽</p>
                <p className="ts-text is-description">
                  {draft.minAmount} 到 {draft.ceiling} 元
                </p>
                {lookFromPresets(draft).length > 0 ? (
                  <div className="s4n-choices">
                    {lookFromPresets(draft).map((amount) => (
                      <span key={amount} className={choiceClass(amount === draft.minAmount)}>
                        {amount}
                      </span>
                    ))}
                  </div>
                ) : null}
                <span className={buttonClass({ tone: "accent", size: "large", fluid: true })}>前往付款</span>
              </div>
            </DonateCanvas>
          </div>
        </section>
      ) : null}
    </div>
  );

  function updateLink(index: number, partial: Partial<SocialLink>) {
    if (draft === null) return;
    const socialLinks = draft.socialLinks.map((link, linkIndex) => (linkIndex === index ? { ...link, ...partial } : link));
    patch({ socialLinks });
  }

  function removeLink(index: number) {
    if (draft === null) return;
    patch({ socialLinks: draft.socialLinks.filter((_, linkIndex) => linkIndex !== index) });
  }

  function addLink() {
    if (draft === null || draft.socialLinks.length >= 8) return;
    const platform = SOCIAL_PLATFORMS[0];
    if (platform === undefined) return;
    patch({
      socialLinks: [...draft.socialLinks, { platform: platform.id, label: platform.label, url: "https://" }],
    });
  }
}

function BackgroundChoice({
  kind,
  current,
  label,
  onPick,
}: {
  kind: BackgroundKind;
  current: BackgroundKind;
  label: string;
  onPick: (kind: BackgroundKind) => void;
}) {
  return (
    <button type="button" className={choiceClass(current === kind)} aria-pressed={current === kind} onClick={() => onPick(kind)}>
      {label}
    </button>
  );
}

function ImageSlot({
  kind,
  label,
  hint,
  url,
  pending,
  disabled,
  onFile,
  onRemove,
}: {
  kind: "avatar" | "banner" | "background";
  label: string;
  hint: string;
  url: string | null;
  pending: boolean;
  disabled: boolean;
  onFile: (file: File) => void;
  onRemove: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  function pick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file !== undefined) onFile(file);
  }

  return (
    <div className="s4n-fields">
      <p className="ts-text is-label">{label}</p>
      {url ? <img className={`s4n-donate-upload is-${kind}`} src={url} alt="" /> : <p className="ts-text is-description">尚未上傳。</p>}
      <div className="s4n-choices">
        <input ref={inputRef} className="s4n-file-input" type="file" accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp" onChange={pick} />
        <button type="button" className={buttonClass({ tone: "accent", loading: pending })} disabled={disabled} onClick={() => inputRef.current?.click()}>
          {pending ? "處理中…" : url ? `更換${label}` : `上傳${label}`}
        </button>
        <button type="button" className={buttonClass({ variant: "outlined" })} disabled={disabled || url === null} onClick={onRemove}>
          移除
        </button>
      </div>
      <p className="ts-text is-description is-small">{hint}</p>
    </div>
  );
}

function lookFromPresets(editor: DonatePageEditor): number[] {
  return editor.presetAmounts.filter((amount) => Number.isInteger(amount) && amount >= editor.minAmount && amount <= editor.ceiling);
}

function imageFields(editor: DonatePageEditor): Pick<DonatePageEditor, "bannerUrl" | "avatarUrl" | "backgroundUrl" | "backgroundKind"> {
  return {
    bannerUrl: editor.bannerUrl,
    avatarUrl: editor.avatarUrl,
    backgroundUrl: editor.backgroundUrl,
    backgroundKind: editor.backgroundKind,
  };
}

function isEditor(value: unknown): value is DonatePageEditor {
  if (typeof value !== "object" || value === null) return false;
  return "title" in value && "minAmount" in value && "backgroundKind" in value;
}

function messageFrom(value: unknown): string | null {
  if (typeof value !== "object" || value === null || !("message" in value)) return null;
  const message = value.message;
  return typeof message === "string" && message.length > 0 && message.length <= 200 ? message : null;
}

function settingsError(error: unknown): string {
  if (!(error instanceof ApiError)) return "設定沒有儲存。";
  const message = messageFrom(error.body);
  if (message !== null) return message;
  if (error.status === 403) return "這個來源不被允許。";
  return "設定沒有儲存。";
}
