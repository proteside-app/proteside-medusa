import { defineRouteConfig } from "@medusajs/admin-sdk"
import { ShieldCheck } from "@medusajs/icons"
import {
  Alert,
  Button,
  Checkbox,
  Container,
  Copy,
  Heading,
  Input,
  Label,
  Select,
  StatusBadge,
  Switch,
  Text,
  Textarea,
  toast,
} from "@medusajs/ui"
import { useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { checkStatus, getView, saveSettings, type AdminView, type ApiError, type PageKey, type Settings } from "../../../lib/api"

const PAGE_KEYS: PageKey[] = ["checkout", "order_confirmation", "cart", "account", "catalog", "all_store"]
const DASHBOARD = "https://app.proteside.com"
const SIGNUP = "https://proteside.com"

type Form = {
  sdk_key: string
  site_url: string
  pages: Record<PageKey, boolean>
  custom_patterns: string
  channel: Settings["channel"]
  calibration: string
  revalidate_hours: string
  embed_rules: boolean
}

function toForm(s: Settings): Form {
  return {
    sdk_key: s.sdk_key ?? "",
    site_url: s.site_url ?? "",
    pages: { ...s.pages },
    custom_patterns: s.custom_patterns ?? "",
    channel: s.channel,
    calibration: s.calibration === null ? "" : String(s.calibration),
    revalidate_hours: String(s.revalidate_hours),
    embed_rules: s.embed_rules,
  }
}

function statusColor(status: AdminView["state"]["status"], connectionError: boolean) {
  if (status === "active") return connectionError ? "orange" : "green"
  if (status === "grace") return "orange"
  if (status === "unknown") return "grey"
  return "red"
}

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div className="flex flex-col gap-y-4 px-6 py-4">
    <Heading level="h2">{title}</Heading>
    {children}
  </div>
)

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-[minmax(180px,240px)_1fr]">
    <Text size="small" leading="compact" weight="plus" className="text-ui-fg-subtle">
      {label}
    </Text>
    <div className="txt-compact-small min-w-0 break-words">{children}</div>
  </div>
)

const ProtesidePage = () => {
  const { t, i18n } = useTranslation()
  const [view, setView] = useState<AdminView | null>(null)
  const [form, setForm] = useState<Form | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [checking, setChecking] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  const fmt = useMemo(() => {
    const locale = i18n.language === "ptBR" ? "pt-BR" : i18n.language || "en"
    return (ms: number | null) => (ms === null ? t("proteside.status.never") : new Date(ms).toLocaleString(locale))
  }, [i18n.language, t])

  useEffect(() => {
    getView()
      .then((v) => {
        setView(v)
        setForm(toForm(v.settings))
      })
      .catch(() => setLoadFailed(true))
  }, [])

  if (loadFailed) {
    return (
      <Container className="px-6 py-4">
        <Alert variant="error">{t("proteside.loadError")}</Alert>
      </Container>
    )
  }
  if (!view || !form) {
    return (
      <Container className="px-6 py-4">
        <Text size="small">{t("proteside.loading")}</Text>
      </Container>
    )
  }

  const { state, diagnostics: diag } = view
  const statusLabel =
    state.connectionError && state.status === "unknown" ? t("proteside.status.connectionError") : t(`proteside.status.${state.status}`)

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => (f ? { ...f, [k]: v } : f))

  const onSave = async () => {
    setSaving(true)
    setFieldErrors({})
    try {
      const v = await saveSettings({
        sdk_key: form.sdk_key.trim() || null,
        site_url: form.site_url.trim() || null,
        pages: form.pages,
        custom_patterns: form.custom_patterns,
        channel: form.channel,
        calibration: form.calibration.trim() === "" ? null : Number(form.calibration),
        revalidate_hours: Number(form.revalidate_hours) as Settings["revalidate_hours"],
        embed_rules: form.embed_rules,
      })
      setView(v)
      setForm(toForm(v.settings))
      toast.success(v.checked ? t("proteside.notice.validated") : t("proteside.notice.saved"))
    } catch (e) {
      const err = e as ApiError
      const next: Record<string, string> = {}
      for (const fe of err.errors ?? []) next[fe.field] = t(`proteside.error.${fe.code}`, { defaultValue: t("proteside.error.generic") })
      setFieldErrors(next)
      toast.error(Object.values(next)[0] ?? t("proteside.notice.error"))
    } finally {
      setSaving(false)
    }
  }

  const onCheck = async () => {
    setChecking(true)
    try {
      const v = await checkStatus()
      setView(v)
      toast.success(t("proteside.notice.checked"))
    } catch {
      toast.error(t("proteside.notice.error"))
    } finally {
      setChecking(false)
    }
  }

  const reasonText = diag.reason ? t(`proteside.diag.reason_${diag.reason}`) : ""

  return (
    <div className="flex flex-col gap-y-3">
      <Container className="divide-y p-0">
        <div className="flex flex-col gap-y-1 px-6 py-4">
          <Heading level="h1">{t("proteside.title")}</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            {t("proteside.description")}
          </Text>
        </div>

        <Section title={t("proteside.section.status")}>
          <div className="flex flex-wrap items-center gap-3">
            <StatusBadge color={statusColor(state.status, state.connectionError)}>{statusLabel}</StatusBadge>
            {state.plan && <Text size="small">{t("proteside.status.plan", { plan: state.plan })}</Text>}
            <Text size="small" className="text-ui-fg-subtle">
              {t("proteside.status.checked", { when: fmt(state.checkedAt) })}
            </Text>
          </div>
          {state.status === "grace" && <Alert variant="warning">{t("proteside.status.graceNotice")}</Alert>}
          {(state.status === "suspended" || state.status === "inactive") && (
            <Alert variant="error">{t("proteside.status.suspendedNotice")}</Alert>
          )}
          {state.status === "invalid" && <Alert variant="error">{t("proteside.status.invalidNotice")}</Alert>}
          {state.domainMismatch && <Alert variant="warning">{t("proteside.status.domainMismatch")}</Alert>}
          {diag.reason === "connection_lost" ? (
            <Alert variant="error">{t("proteside.status.connectionLost")}</Alert>
          ) : (
            state.connectionError && (
              <Alert variant="warning">{t("proteside.status.connectionNotice", { message: state.message ?? "?" })}</Alert>
            )
          )}
          <div className="flex flex-wrap gap-2">
            <Button size="small" variant="secondary" onClick={onCheck} isLoading={checking} disabled={!view.settings.sdk_key}>
              {checking ? t("proteside.action.checking") : t("proteside.action.check")}
            </Button>
            <Button size="small" variant="transparent" asChild>
              <a href={DASHBOARD} target="_blank" rel="noopener noreferrer">
                {t("proteside.action.openDashboard")}
              </a>
            </Button>
          </div>
        </Section>

        <Section title={t("proteside.section.activation")}>
          <div className="flex flex-col gap-y-2">
            <Label htmlFor="proteside-key" size="small" weight="plus">
              {t("proteside.field.sdkKey")}
            </Label>
            <Input
              id="proteside-key"
              value={form.sdk_key}
              placeholder="pk_live_…"
              autoComplete="off"
              spellCheck={false}
              className="font-mono"
              aria-invalid={!!fieldErrors.sdk_key}
              onChange={(e) => set("sdk_key", e.target.value)}
            />
            <Text size="xsmall" className="text-ui-fg-subtle">
              {t("proteside.field.sdkKeyHelp")}
            </Text>
            {fieldErrors.sdk_key && (
              <Text size="xsmall" className="text-ui-fg-error">
                {fieldErrors.sdk_key}
              </Text>
            )}
            {!view.settings.sdk_key && (
              <Text size="xsmall">
                {t("proteside.action.noAccount")}{" "}
                <a className="text-ui-fg-interactive" href={SIGNUP} target="_blank" rel="noopener noreferrer">
                  {t("proteside.action.getProteside")}
                </a>
              </Text>
            )}
          </div>
          <div className="flex flex-col gap-y-2">
            <Label htmlFor="proteside-site" size="small" weight="plus">
              {t("proteside.field.siteUrl")}
            </Label>
            <Input
              id="proteside-site"
              value={form.site_url}
              placeholder={diag.siteUrl ?? "https://shop.example.com"}
              aria-invalid={!!fieldErrors.site_url}
              onChange={(e) => set("site_url", e.target.value)}
            />
            <Text size="xsmall" className="text-ui-fg-subtle">
              {t("proteside.field.siteUrlHelp")}
            </Text>
            {fieldErrors.site_url && (
              <Text size="xsmall" className="text-ui-fg-error">
                {fieldErrors.site_url}
              </Text>
            )}
          </div>
        </Section>

        <Section title={t("proteside.section.pages")}>
          <Text size="small" className="text-ui-fg-subtle">
            {t("proteside.pages.help")}
          </Text>
          <div className="flex flex-col gap-y-3">
            {PAGE_KEYS.map((k) => (
              <div key={k} className="flex items-center gap-x-2">
                <Checkbox
                  id={`proteside-page-${k}`}
                  checked={form.pages[k]}
                  disabled={k !== "all_store" && form.pages.all_store}
                  onCheckedChange={(v) => set("pages", { ...form.pages, [k]: v === true })}
                />
                <Label htmlFor={`proteside-page-${k}`} size="small">
                  {t(`proteside.pages.${k}`)}
                </Label>
              </div>
            ))}
          </div>
          <div className="flex flex-col gap-y-2">
            <Label htmlFor="proteside-custom" size="small" weight="plus">
              {t("proteside.pages.custom")}
            </Label>
            <Textarea
              id="proteside-custom"
              rows={3}
              className="font-mono"
              value={form.custom_patterns}
              disabled={form.pages.all_store}
              onChange={(e) => set("custom_patterns", e.target.value)}
            />
            <Text size="xsmall" className="text-ui-fg-subtle">
              {t("proteside.pages.customHelp")}
            </Text>
          </div>
        </Section>

        <Section title={t("proteside.section.options")}>
          <div className="flex items-start gap-x-3">
            <Switch id="proteside-embed" checked={form.embed_rules} onCheckedChange={(v) => set("embed_rules", v)} />
            <div className="flex flex-col gap-y-1">
              <Label htmlFor="proteside-embed" size="small" weight="plus">
                {t("proteside.field.embedRules")}
              </Label>
              <Text size="xsmall" className="text-ui-fg-subtle">
                {t("proteside.field.embedRulesHelp")}
              </Text>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="flex flex-col gap-y-2">
              <Label size="small" weight="plus">
                {t("proteside.field.channel")}
              </Label>
              <Select value={form.channel} onValueChange={(v) => set("channel", v as Form["channel"])}>
                <Select.Trigger>
                  <Select.Value />
                </Select.Trigger>
                <Select.Content>
                  <Select.Item value="dashboard">{t("proteside.field.channelDashboard")}</Select.Item>
                  <Select.Item value="stable">{t("proteside.field.channelStable")}</Select.Item>
                  <Select.Item value="latest">{t("proteside.field.channelLatest")}</Select.Item>
                </Select.Content>
              </Select>
            </div>
            <div className="flex flex-col gap-y-2">
              <Label size="small" weight="plus">
                {t("proteside.field.revalidate")}
              </Label>
              <Select value={form.revalidate_hours} onValueChange={(v) => set("revalidate_hours", v)}>
                <Select.Trigger>
                  <Select.Value />
                </Select.Trigger>
                <Select.Content>
                  {["6", "12", "24"].map((h) => (
                    <Select.Item key={h} value={h}>
                      {t("proteside.field.hours", { count: Number(h) })}
                    </Select.Item>
                  ))}
                </Select.Content>
              </Select>
            </div>
            <div className="flex flex-col gap-y-2">
              <Label htmlFor="proteside-cal" size="small" weight="plus">
                {t("proteside.field.calibration")}
              </Label>
              <Input
                id="proteside-cal"
                type="number"
                min={10}
                max={120}
                value={form.calibration}
                aria-invalid={!!fieldErrors.calibration}
                onChange={(e) => set("calibration", e.target.value)}
              />
            </div>
          </div>
          <Text size="xsmall" className="text-ui-fg-subtle">
            {t("proteside.field.calibrationHelp")}
          </Text>
          {fieldErrors.calibration && (
            <Text size="xsmall" className="text-ui-fg-error">
              {fieldErrors.calibration}
            </Text>
          )}
        </Section>

        <div className="flex justify-end px-6 py-4">
          <Button size="small" onClick={onSave} isLoading={saving}>
            {saving ? t("proteside.action.saving") : t("proteside.action.save")}
          </Button>
        </div>
      </Container>

      <Container className="divide-y p-0">
        <Section title={t("proteside.section.storefront")}>
          <Text size="small">{t("proteside.storefront.intro")}</Text>
          <Text size="small">{t("proteside.storefront.nextjs")}</Text>
          <Alert variant="info">
            <div className="flex flex-col gap-y-1">
              <Text size="small" weight="plus">
                {t("proteside.storefront.orderTitle")}
              </Text>
              <Text size="small">{t("proteside.storefront.order")}</Text>
            </div>
          </Alert>
          <Text size="xsmall" className="text-ui-fg-subtle">
            {t("proteside.storefront.readme")}
          </Text>
        </Section>

        <Section title={t("proteside.section.diagnostics")}>
          <div className="flex flex-col gap-y-3">
            <Row label={t("proteside.diag.decision")}>
              <StatusBadge color={diag.enabled ? "green" : "grey"}>
                {diag.enabled ? t("proteside.diag.on") : `${t("proteside.diag.off")}: ${reasonText}`}
              </StatusBadge>
            </Row>
            <Row label={t("proteside.diag.channel")}>
              {diag.channel} ({t(`proteside.diag.channelSource_${diag.channelSource}`)})
            </Row>
            <Row label={t("proteside.diag.shield")}>
              <span className="font-mono">{diag.shieldUrl}</span>
            </Row>
            <Row label={t("proteside.diag.bootstrapper")}>{diag.bootstrapperVersion}</Row>
            <Row label={t("proteside.diag.rules")}>
              {diag.inlineRules} / {diag.inlineGtm}
            </Row>
            <Row label={t("proteside.diag.csp")}>
              {diag.cspHash ? (
                <div className="flex flex-col gap-y-1">
                  <div className="flex items-center gap-x-2">
                    <span className="font-mono break-all">'{diag.cspHash}'</span>
                    <Copy content={`'${diag.cspHash}'`} />
                  </div>
                  <Text size="xsmall" className="text-ui-fg-subtle">
                    {t("proteside.diag.cspHelp")}
                  </Text>
                </div>
              ) : (
                "—"
              )}
            </Row>
            <Row label={t("proteside.diag.size")}>{diag.scriptBytes ? `${(diag.scriptBytes / 1024).toFixed(1)} KB` : "—"}</Row>
            <Row label={t("proteside.diag.site")}>{diag.siteUrl ?? "—"}</Row>
            <Row label={t("proteside.diag.patterns")}>
              {diag.patterns.length ? (
                <ul className="font-mono flex flex-col gap-y-0.5">
                  {diag.patterns.map((p) => (
                    <li key={p} className="break-all">
                      {p}
                    </li>
                  ))}
                </ul>
              ) : (
                "—"
              )}
            </Row>
            <Row label={t("proteside.diag.nextCheck")}>{diag.nextCheckAt ? fmt(diag.nextCheckAt) : "—"}</Row>
          </div>
          <Text size="xsmall" className="text-ui-fg-subtle">
            {t("proteside.diag.verify")} · v{view.version}
          </Text>
        </Section>
      </Container>
    </div>
  )
}

export const config = defineRouteConfig({
  label: "proteside.menu",
  translationNs: "translation",
  icon: ShieldCheck,
})

export default ProtesidePage
