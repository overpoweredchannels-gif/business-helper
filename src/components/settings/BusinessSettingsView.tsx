"use client";

import { useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { ArrowLeft, Banknote, ChevronRight, Coins, Languages, Store, SquarePen, HardDriveDownload, LayoutGrid, CreditCard, MapPin, Camera, FileCheck2, RefreshCw, Download, Upload, ShieldAlert } from "lucide-react";
import { useRegional } from "@/components/regional/RegionalProvider";
import { navigationText } from "@/lib/regional/navigation";
import { RegionalSettingsPanel } from "@/components/regional/RegionalSettingsPanel";
import { CurrencySwitcher } from "@/components/regional/CurrencySwitcher";
import AppearanceSetting from "@/components/settings/AppearanceSetting";
import { PaymentAccountsPanel } from "@/components/settings/PaymentAccountsPanel";
import BusinessLocationMapPicker from "@/components/settings/BusinessLocationMapPicker";
import { SetOwnerPasswordCard } from "@/components/settings/SetOwnerPasswordCard";
import { OwnerMobileCard } from "@/components/settings/OwnerMobileCard";
import { SaveFeedbackToast, type SaveFeedback } from "@/components/settings/SaveFeedbackToast";
import { PhoneWithCode } from "@/components/customers/PhoneWithCode";
import { countNoSaleEvents, filterDrawerEvents, summarizeDrawerEvents, type DrawerEventRow } from "@/lib/print/drawer-events";
import { formatBooksMoney } from "@/lib/tradeos/formatters";
import type { SettingsPage } from "@/features/business-settings/settings-route";
import "./business-settings.css";

type RequestFn = (url: string, init?: RequestInit) => Promise<Response>;
type BackupEntry = { at: string; size: number; verified: boolean; skipped?: number };
type WebRestore = { backup: unknown; exportedAt: string; totalRows: number };
export type BusinessSettingsViewProps = {
  businessSettingsName: string;
  setBusinessSettingsName: (value: string) => void;
  businessSettingsPhone: string;
  setBusinessSettingsPhone: (value: string) => void;
  businessSettingsAddress: string;
  setBusinessSettingsAddress: (value: string) => void;
  businessSettingsCity: string;
  setBusinessSettingsCity: (value: string) => void;
  businessSettingsLogoUrl: string;
  setBusinessSettingsLogoUrl: (value: string) => void;
  businessSettingsWhatsapp: string;
  setBusinessSettingsWhatsapp: (value: string) => void;
  businessSettingsEmail: string;
  setBusinessSettingsEmail: (value: string) => void;
  businessSettingsMapsUrl: string;
  businessSettingsLatitude: string;
  setBusinessSettingsLatitude: (value: string) => void;
  businessSettingsLongitude: string;
  setBusinessSettingsLongitude: (value: string) => void;
  businessSettingsNtn: string;
  setBusinessSettingsNtn: (value: string) => void;
  businessSettingsStrn: string;
  setBusinessSettingsStrn: (value: string) => void;
  businessSettingsSaleFooter: string;
  setBusinessSettingsSaleFooter: (value: string) => void;
  businessSettingsPurchaseFooter: string;
  setBusinessSettingsPurchaseFooter: (value: string) => void;
  owner: boolean;
  activeOwner: boolean;
  desktop: boolean;
  settingsPage: SettingsPage;
  navigateSettings: (page: SettingsPage) => void;
  settingsLoadState: "idle" | "loading" | "ready" | "failed";
  settingsReady: boolean;
  settingsToast: SaveFeedback | null;
  setSettingsToast: (value: SaveFeedback | null) => void;
  showSettingsToast: (kind: SaveFeedback["kind"], message: string) => void;
  businessSettingsError: string | null;
  setBusinessSettingsError: (value: string | null) => void;
  settingsFieldErrors: Record<string, string>;
  booksCurrency: string;
  searchScopeKey: string;
  authorizedFetch: RequestFn;
  cloudFetch: RequestFn;
  profileExtrasAvailable: boolean;
  logoUploading: boolean;
  handleUploadBusinessLogo: (file: File | null) => Promise<void>;
  handleBusinessSettingsMapsUrlChange: (value: string) => void;
  mapsPinStatus: "extracted" | "resolving" | null;
  renderSettingsSaveBar: (page: "profile" | "drawer") => ReactNode;
  backupBusy: boolean;
  setBackupBusy: (busy: boolean) => void;
  backupLegacyPending: boolean;
  handleExportBackup: () => Promise<void>;
  handleRestoreBackup: (confirmLegacy?: boolean) => Promise<void>;
  backupHistory: BackupEntry[];
  setBackupHistory: Dispatch<SetStateAction<BackupEntry[]>>;
  webRestorePending: WebRestore | null;
  setWebRestorePending: (pending: WebRestore | null) => void;
  webRestoreConfirmed: boolean;
  setWebRestoreConfirmed: (value: boolean) => void;
  businessSettingsDrawerNoSaleStaffAllowed: boolean;
  setBusinessSettingsDrawerNoSaleStaffAllowed: (value: boolean) => void;
  drawerEvents: DrawerEventRow[];
  drawerEventsLoading: boolean;
  fetchDrawerEvents: () => Promise<void>;
  drawerEventTypeFilter: string;
  setDrawerEventTypeFilter: (value: string) => void;
  drawerEventResultFilter: string;
  setDrawerEventResultFilter: (value: string) => void;
};

/** Shared settings presentation. The owner shell retains state, route guards,
 * profile/drawer saves and all server contracts. */
export function BusinessSettingsView({
  businessSettingsName,
  setBusinessSettingsName,
  businessSettingsPhone,
  setBusinessSettingsPhone,
  businessSettingsAddress,
  setBusinessSettingsAddress,
  businessSettingsCity,
  setBusinessSettingsCity,
  businessSettingsLogoUrl,
  setBusinessSettingsLogoUrl,
  businessSettingsWhatsapp,
  setBusinessSettingsWhatsapp,
  businessSettingsEmail,
  setBusinessSettingsEmail,
  businessSettingsMapsUrl,
  businessSettingsLatitude,
  setBusinessSettingsLatitude,
  businessSettingsLongitude,
  setBusinessSettingsLongitude,
  businessSettingsNtn,
  setBusinessSettingsNtn,
  businessSettingsStrn,
  setBusinessSettingsStrn,
  businessSettingsSaleFooter,
  setBusinessSettingsSaleFooter,
  businessSettingsPurchaseFooter,
  setBusinessSettingsPurchaseFooter,
  owner,
  activeOwner,
  desktop,
  settingsPage,
  navigateSettings,
  settingsLoadState,
  settingsReady,
  settingsToast,
  setSettingsToast,
  showSettingsToast,
  businessSettingsError,
  setBusinessSettingsError,
  settingsFieldErrors,
  booksCurrency,
  searchScopeKey,
  authorizedFetch,
  cloudFetch,
  profileExtrasAvailable,
  logoUploading,
  handleUploadBusinessLogo,
  handleBusinessSettingsMapsUrlChange,
  mapsPinStatus,
  renderSettingsSaveBar,
  backupBusy,
  setBackupBusy,
  backupLegacyPending,
  handleExportBackup,
  handleRestoreBackup,
  backupHistory,
  setBackupHistory,
  webRestorePending,
  setWebRestorePending,
  webRestoreConfirmed,
  setWebRestoreConfirmed,
  businessSettingsDrawerNoSaleStaffAllowed,
  setBusinessSettingsDrawerNoSaleStaffAllowed,
  drawerEvents,
  drawerEventsLoading,
  fetchDrawerEvents,
  drawerEventTypeFilter,
  setDrawerEventTypeFilter,
  drawerEventResultFilter,
  setDrawerEventResultFilter,
}: BusinessSettingsViewProps) {
  const { t, language } = useRegional();
  const [restorePreWarn, setRestorePreWarn] = useState(false);
  const fmtWhen = (iso: string) => { const d = new Date(iso); return Number.isFinite(d.getTime()) ? new Intl.DateTimeFormat(language === "ur" ? "ur-PK" : language, { year: "numeric", month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(d) : iso; };
  const navGroups: { title: string; entries: { page: SettingsPage; label: string; Icon: typeof Store; hint: string; value: string }[] }[] = [
    { title: t('settings.general'), entries: [
      { page: "profile" as const, label: t('settings.profile'), Icon: Store, hint: t('settings.profileHint'), value: "" },
      { page: "regional" as const, label: t('settings.regional'), Icon: Languages, hint: t('settings.regionalHint'), value: ({ en: "English", es: "Español", it: "Italiano", ur: "اردو" } as Record<string,string>)[language] ?? language },
    ] },
    { title: navigationText("Money", language), entries: [
      { page: "currency" as const, label: t('settings.currency'), Icon: Coins, hint: t('settings.currencyHint'), value: booksCurrency },
      { page: "payment-accounts" as const, label: t('settings.paymentAccounts'), Icon: CreditCard, hint: t('settings.paymentAccountsHint'), value: "" },
    ] },
    { title: t('settings.operations'), entries: [
      { page: "drawer" as const, label: t('settings.drawer'), Icon: Banknote, hint: t('settings.drawerHint'), value: "" },
      { page: "backup" as const, label: t('settings.backup'), Icon: HardDriveDownload, hint: t('settings.backupHint'), value: "" },
    ] },
  ];
  const current = navGroups.flatMap(group => group.entries).find(entry => entry.page === settingsPage);
  return (
        <section data-business-settings data-settings-page={settingsPage} className="business-settings workspace-section operations-screen mx-auto w-full min-w-0">
          <header className="bs-main-header">
            <h2 className="bs-title">{t('settings.title')}</h2>
            <p className="text-sm text-muted-foreground">{t('settings.homeSubtitle')}</p>
          </header>
          <div className="bs-layout">
            <nav className="bs-local-navigation" aria-label={t('settings.title')}>
              <button type="button" aria-current={settingsPage === "home" ? "page" : undefined} onClick={() => navigateSettings("home")} className="bs-nav-row">
                <LayoutGrid aria-hidden="true"/><span>{navigationText("Overview", language)}</span>
              </button>
              {navGroups.map(group => <div key={group.title} className="bs-nav-group">
                <p>{group.title}</p>
                {group.entries.map(({page,label,Icon}) => <button key={page} type="button" aria-current={settingsPage === page ? "page" : undefined} onClick={() => navigateSettings(page)} className="bs-nav-row">
                  <Icon aria-hidden="true"/><span>{label}</span>
                </button>)}
              </div>)}
            </nav>
            <div className="bs-main">          <SaveFeedbackToast feedback={settingsToast} onDismiss={() => setSettingsToast(null)} />
          {settingsLoadState === "loading" && (
            <p role="status" className="mb-4 text-sm text-muted-foreground">{t('settings.loading')}</p>
          )}
          {businessSettingsError && (
            <p role="alert" className="mb-4 whitespace-pre-wrap break-words rounded-xl border border-destructive/30 bg-destructive-bg px-4 py-3 text-sm font-medium text-destructive">{businessSettingsError}</p>
          )}
          {!owner && settingsPage !== "home" && (
            <p role="note" className="mb-4 rounded-xl border border-border bg-muted px-4 py-3 text-sm font-medium text-muted-foreground">{t('settings.readOnlyOwner')}</p>
          )}

          {settingsPage === "home" && (
            <div className="bs-hub">
              <button
                type="button"
                onClick={() => navigateSettings("profile")}
                className="bs-identity-card group"
              >
                {businessSettingsLogoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- owner-uploaded logo from public storage
                  <img src={businessSettingsLogoUrl} alt="" className="size-14 shrink-0 rounded-xl border border-border bg-background object-contain sm:size-14" />
                ) : (
                  <span aria-hidden className="flex size-14 shrink-0 items-center justify-center rounded-xl bg-primary-light text-lg font-bold text-primary sm:size-14 sm:text-xl">
                    {(businessSettingsName || t('settings.profile')).trim().charAt(0).toUpperCase()}
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-semibold text-muted-foreground">{t('settings.profile')}</span>
                  <span className="mt-1 block break-words text-lg font-semibold tracking-tight text-foreground sm:text-xl">
                    {businessSettingsName || t('settings.profile')}
                  </span>
                  <span className="mt-1 block break-words text-sm text-muted-foreground">
                    {[businessSettingsCity, businessSettingsPhone].filter(Boolean).join(" · ") || t('settings.profileHint')}
                  </span>
                </span>
                <span className="bs-edit-affordance"><SquarePen aria-hidden="true"/><span>{navigationText(owner ? "Edit" : "Open details",language)}</span></span>
              </button>
              <div className="bs-appearance"><AppearanceSetting /></div>
              <div className="bs-hub-groups">
                {navGroups.map(group => {
                  const entries = group.entries.filter(entry => entry.page !== "profile");
                  return <section key={group.title} className="bs-hub-group">
                    <h3>{group.title}</h3>
                    <div className="bs-hub-card">
                      {entries.map(({page,label,hint,value,Icon}) => <button type="button" key={page} className="bs-hub-row" onClick={() => navigateSettings(page)}>
                        <span className="bs-symbol"><Icon aria-hidden="true"/></span>
                        <span className="min-w-0 flex-1">
                          <span className="bs-row-title">{label}</span>
                          <span className="bs-row-hint">{hint}</span>
                          {value && <span className="bs-row-value"><bdi>{value}</bdi></span>}
                        </span>
                        <ChevronRight aria-hidden="true" className="bs-chevron rtl:rotate-180"/>
                      </button>)}
                    </div>
                  </section>;
                })}
              </div>
            {desktop && owner && (
              <div className="rounded-lg border border-border bg-background p-4">
                <h3 className="text-base font-semibold text-foreground">{t('backup.title')}</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  {t('backup.description')}
                </p>
                <div className="mt-4 flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => void handleExportBackup()}
                    disabled={backupBusy}
                    className="min-h-11 rounded bg-primary px-4 py-2 text-white hover:bg-primary/90 disabled:bg-primary/30"
                  >
                    {t('backup.export')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRestoreBackup()}
                    disabled={backupBusy}
                    className="min-h-11 rounded border border-input bg-background px-4 py-2 text-foreground hover:bg-muted disabled:opacity-50"
                  >
                    {t('backup.restore')}
                  </button>
                </div>
                {backupLegacyPending && (
                  <button
                    type="button"
                    onClick={() => void handleRestoreBackup(true)}
                    disabled={backupBusy}
                    className="mt-3 min-h-11 rounded border border-input bg-background px-4 py-2 text-foreground hover:bg-muted disabled:opacity-50"
                  >
                    {t('backup.restoreLegacyConfirm')}
                  </button>
                )}
                {backupBusy && <p className="mt-3 text-sm text-muted-foreground">{t('backup.working')}</p>}
              </div>
            )}
            </div>
          )}

          {settingsPage !== "home" && (
            <div className="bs-detail">
              <button
                type="button"
                onClick={() => navigateSettings("home")}
                className="bs-back inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-semibold text-primary transition hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />
                <span>{t('settings.back')}</span>
              </button>
              <header className="bs-detail-heading">
                {current && <span className="bs-symbol"><current.Icon aria-hidden="true"/></span>}
                <div className="min-w-0">
                  <h3 className="bs-detail-title">{current?.label}</h3>
                  {businessSettingsName && <p className="mt-1 break-words text-sm text-muted-foreground"><bdi>{businessSettingsName}</bdi></p>}
                </div>
              </header>

              {settingsPage === "regional" && (
                <RegionalSettingsPanel key={searchScopeKey} variant="regional" businessName={businessSettingsName} request={authorizedFetch} canEdit={activeOwner} />
              )}
              {settingsPage === "currency" && (
                <>
                  {activeOwner && (
                    <div className="rounded-2xl border border-border bg-card p-4 shadow-workspace-card sm:p-5">
                      <h4 className="text-base font-bold text-foreground">{t('settings.currency')} · {booksCurrency}</h4>
                      <p className="mb-3 mt-1 text-sm text-muted-foreground">{t('settings.currencySwitchHint')}</p>
                      <CurrencySwitcher canSwitch align="left" />
                    </div>
                  )}
                </>
              )}

              {settingsPage === "payment-accounts" && (
                <PaymentAccountsPanel key={searchScopeKey} request={cloudFetch} canEdit={activeOwner} booksCurrency={booksCurrency} businessName={businessSettingsName} />
              )}

              {settingsPage === "profile" && (
                <div className="bs-profile">
                  {/* Identity preview: how the business appears on documents. */}
                  <div className="flex min-w-0 items-center gap-3 rounded-2xl border border-border bg-card p-4 shadow-workspace-card sm:gap-4 sm:p-5">
                    {businessSettingsLogoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element -- owner-uploaded logo from public storage
                      <img src={businessSettingsLogoUrl} alt="" className="size-14 shrink-0 rounded-2xl border border-border bg-background object-contain sm:size-16" />
                    ) : (
                      <span aria-hidden className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-primary-light text-xl font-bold text-primary sm:size-16 sm:text-2xl">
                        {(businessSettingsName || t('settings.profile')).trim().charAt(0).toUpperCase()}
                      </span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block break-words text-lg font-bold tracking-tight text-foreground sm:text-xl">
                        {businessSettingsName || t('settings.profile')}
                      </span>
                      <span className="mt-0.5 block break-words text-sm text-muted-foreground">
                        {[businessSettingsCity, businessSettingsPhone].filter(Boolean).join(" · ") || t('settings.profileIdentityHint')}
                      </span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">{t('settings.profileIdentityHint')}</span>
                    </span>
                  </div>

                  {!profileExtrasAvailable && (
                    <p role="note" className="rounded-xl border border-border bg-muted px-4 py-3 text-sm font-medium text-muted-foreground">{t('settings.profileExtrasUnavailable')}</p>
                  )}

                  <div className="bs-profile-form operations-controls">
                    {owner && <SetOwnerPasswordCard />}
                    {owner && <OwnerMobileCard request={authorizedFetch} />}
                    {/* Logo */}
                    <div className="bs-section-card flex min-w-0 flex-wrap items-center gap-3">
                      <span className="bs-symbol"><Camera aria-hidden="true"/></span>
                      <div className="min-w-0 flex-1 basis-48">
                        <p className="text-sm font-medium text-foreground">{t('settings.profileLogo')}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">{t('settings.logoHint')}</p>
                        {settingsFieldErrors.logo_url && (
                          <p role="alert" className="mt-1 text-sm font-medium text-destructive">{settingsFieldErrors.logo_url}</p>
                        )}
                      </div>
                      {owner && (
                        <div className="flex shrink-0 flex-wrap gap-2">
                          <label className={`inline-flex min-h-11 cursor-pointer items-center rounded-lg border border-input bg-background px-4 text-sm font-semibold text-foreground transition hover:bg-muted focus-within:outline-none focus-within:ring-2 focus-within:ring-ring ${!settingsReady || !profileExtrasAvailable || logoUploading ? "pointer-events-none opacity-50" : ""}`}>
                            <SquarePen aria-hidden="true" className="me-2 size-4 shrink-0"/> {logoUploading ? t('common.saving') : businessSettingsLogoUrl ? t('settings.changeLogo') : t('settings.uploadLogo')}
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp"
                              className="sr-only"
                              disabled={!settingsReady || !profileExtrasAvailable || logoUploading}
                              onChange={(e) => { void handleUploadBusinessLogo(e.target.files?.[0] ?? null); e.target.value = ""; }}
                            />
                          </label>
                          {businessSettingsLogoUrl && (
                            <button type="button" disabled={!settingsReady || !profileExtrasAvailable} onClick={() => setBusinessSettingsLogoUrl("")} className="min-h-11 rounded-lg px-3 text-sm font-semibold text-destructive transition hover:bg-destructive-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">
                              {t('settings.removeLogo')}
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Contact */}
                    <div className="bs-section-card space-y-4">
                      <h4 className="bs-card-title"><Store aria-hidden="true"/>{t('settings.profileContact')}</h4>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <label className="flex min-w-0 flex-col gap-2 text-sm">
                          <span className="font-medium text-foreground">{t('settings.businessName')}</span>
                          <input type="text" value={businessSettingsName} disabled={!settingsReady || !owner} aria-invalid={Boolean(settingsFieldErrors.name)} onChange={(e) => setBusinessSettingsName(e.target.value)} className="min-h-11 w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60" />
                          {settingsFieldErrors.name && (
                            <span role="alert" className="text-sm font-medium text-destructive">{settingsFieldErrors.name}</span>
                          )}
                        </label>
                        <div className="min-w-0">
                          <PhoneWithCode compact label={t('customers.phone')} value={businessSettingsPhone} disabled={!settingsReady || !owner} onChange={setBusinessSettingsPhone} />
                        </div>
                        <div className="min-w-0">
                          <PhoneWithCode compact label={t('customers.whatsapp')} value={businessSettingsWhatsapp} disabled={!settingsReady || !owner || !profileExtrasAvailable} onChange={setBusinessSettingsWhatsapp} />
                          {settingsFieldErrors.whatsapp_number && (
                            <span role="alert" className="mt-1 block text-sm font-medium text-destructive">{settingsFieldErrors.whatsapp_number}</span>
                          )}
                          {businessSettingsPhone && businessSettingsWhatsapp !== businessSettingsPhone && (
                            <button type="button" disabled={!settingsReady || !owner || !profileExtrasAvailable} onClick={() => setBusinessSettingsWhatsapp(businessSettingsPhone)} className="mt-1 min-h-11 self-start rounded-lg px-2 text-sm font-semibold text-primary hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">{t('settings.whatsappSameAsPhone')}</button>
                          )}
                          {!businessSettingsWhatsapp && <span className="mt-1 block text-xs text-muted-foreground">{t('settings.whatsappEmptyHint')}</span>}
                        </div>
                        <label className="flex min-w-0 flex-col gap-2 text-sm">
                          <span className="font-medium text-foreground">{t('customers.email')} <span className="font-normal text-muted-foreground">({t('settings.optional')})</span></span>
                          <input type="email" inputMode="email" autoComplete="email" value={businessSettingsEmail} disabled={!settingsReady || !owner || !profileExtrasAvailable} aria-invalid={Boolean(settingsFieldErrors.email)} onChange={(e) => setBusinessSettingsEmail(e.target.value)} className="min-h-11 w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60" />
                          {settingsFieldErrors.email && (
                            <span role="alert" className="text-sm font-medium text-destructive">{settingsFieldErrors.email}</span>
                          )}
                        </label>
                      </div>
                    </div>

                    {/* Location */}
                    <div className="bs-section-card space-y-4">
                      <h4 className="bs-card-title"><MapPin aria-hidden="true"/>{t('settings.profileLocation')}</h4>
                      <BusinessLocationMapPicker latitude={businessSettingsLatitude} longitude={businessSettingsLongitude} disabled={!settingsReady || !owner || !profileExtrasAvailable} onSelect={(sel) => { if (sel.address) setBusinessSettingsAddress(sel.address); if (sel.city) setBusinessSettingsCity(sel.city); setBusinessSettingsLatitude(String(sel.latitude)); setBusinessSettingsLongitude(String(sel.longitude)); handleBusinessSettingsMapsUrlChange(sel.mapsUrl); }} />
                      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_12rem]">
                        <label className="flex min-w-0 flex-col gap-2 text-sm">
                          <span className="font-medium text-foreground">{t('customers.address')}</span>
                          <input type="text" value={businessSettingsAddress} disabled={!settingsReady || !owner} onChange={(e) => setBusinessSettingsAddress(e.target.value)} className="min-h-11 w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60" />
                        </label>
                        <label className="flex min-w-0 flex-col gap-2 text-sm">
                          <span className="font-medium text-foreground">{t('customers.city')}</span>
                          <input type="text" value={businessSettingsCity} disabled={!settingsReady || !owner} onChange={(e) => setBusinessSettingsCity(e.target.value)} className="min-h-11 w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60" />
                        </label>
                      </div>
                      <label className="flex min-w-0 flex-col gap-2 text-sm">
                        <span className="font-medium text-foreground">{t('settings.googleMapsLink')} <span className="font-normal text-muted-foreground">({t('settings.optional')})</span></span>
                        <input type="url" inputMode="url" placeholder="https://maps.app.goo.gl/…" value={businessSettingsMapsUrl} disabled={!settingsReady || !owner || !profileExtrasAvailable} aria-invalid={Boolean(settingsFieldErrors.google_maps_url)} onChange={(e) => handleBusinessSettingsMapsUrlChange(e.target.value)} className="min-h-11 w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60" />
                        <span className="text-xs text-muted-foreground">{t('settings.googleMapsHint')}</span>
                        {mapsPinStatus === "extracted" && (
                          <span role="status" className="text-xs font-medium text-success">{t('settings.mapsPinExtracted')}</span>
                        )}
                        {mapsPinStatus === "resolving" && (
                          <span role="status" className="text-xs text-muted-foreground">{t('settings.mapsPinResolving')}</span>
                        )}
                        {settingsFieldErrors.google_maps_url && (
                          <span role="alert" className="text-sm font-medium text-destructive">{settingsFieldErrors.google_maps_url}</span>
                        )}
                        {businessSettingsMapsUrl.trim().startsWith("https://") && (
                          <a href={businessSettingsMapsUrl.trim()} target="_blank" rel="noreferrer" className="inline-flex min-h-11 w-fit items-center text-sm font-semibold text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                            {t('settings.openInMaps')}
                          </a>
                        )}
                      </label>
                      <div className="bs-field-pair grid grid-cols-2 gap-3 sm:gap-4">
                        <label className="flex min-w-0 flex-col gap-2 text-sm">
                          <span className="font-medium text-foreground">{t('settings.latitude')}</span>
                          <input type="text" inputMode="decimal" placeholder="31.5204" value={businessSettingsLatitude} disabled={!settingsReady || !owner || !profileExtrasAvailable} aria-invalid={Boolean(settingsFieldErrors.latitude)} onChange={(e) => setBusinessSettingsLatitude(e.target.value)} className="min-h-11 w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60" />
                          {settingsFieldErrors.latitude && (
                            <span role="alert" className="text-sm font-medium text-destructive">{settingsFieldErrors.latitude}</span>
                          )}
                        </label>
                        <label className="flex min-w-0 flex-col gap-2 text-sm">
                          <span className="font-medium text-foreground">{t('settings.longitude')}</span>
                          <input type="text" inputMode="decimal" placeholder="74.3587" value={businessSettingsLongitude} disabled={!settingsReady || !owner || !profileExtrasAvailable} aria-invalid={Boolean(settingsFieldErrors.longitude)} onChange={(e) => setBusinessSettingsLongitude(e.target.value)} className="min-h-11 w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60" />
                          {settingsFieldErrors.longitude && (
                            <span role="alert" className="text-sm font-medium text-destructive">{settingsFieldErrors.longitude}</span>
                          )}
                        </label>
                      </div>
                      <p className="text-xs text-muted-foreground">{t('settings.coordsHint')}</p>
                    </div>

                    {/* Tax */}
                    <div className="bs-section-card space-y-4">
                      <h4 className="bs-card-title"><FileCheck2 aria-hidden="true"/>{t('settings.profileTax')}</h4>
                      <div className="bs-field-pair grid grid-cols-2 gap-3 sm:gap-4">
                        <label className="flex min-w-0 flex-col gap-2 text-sm">
                          <span className="font-medium text-foreground">{t('settings.ntn')}</span>
                          <input type="text" value={businessSettingsNtn} disabled={!settingsReady || !owner || !profileExtrasAvailable} aria-invalid={Boolean(settingsFieldErrors.ntn)} onChange={(e) => setBusinessSettingsNtn(e.target.value)} className="min-h-11 w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60" />
                          {settingsFieldErrors.ntn && (
                            <span role="alert" className="text-sm font-medium text-destructive">{settingsFieldErrors.ntn}</span>
                          )}
                        </label>
                        <label className="flex min-w-0 flex-col gap-2 text-sm">
                          <span className="font-medium text-foreground">{t('settings.strn')}</span>
                          <input type="text" value={businessSettingsStrn} disabled={!settingsReady || !owner || !profileExtrasAvailable} aria-invalid={Boolean(settingsFieldErrors.strn)} onChange={(e) => setBusinessSettingsStrn(e.target.value)} className="min-h-11 w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60" />
                          {settingsFieldErrors.strn && (
                            <span role="alert" className="text-sm font-medium text-destructive">{settingsFieldErrors.strn}</span>
                          )}
                        </label>
                      </div>
                      <p className="text-xs text-muted-foreground">{t('settings.taxHint')}</p>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <label className="flex min-w-0 flex-col gap-2 text-sm">
                          <span className="font-medium text-foreground">{t('settings.saleFooterText')}</span>
                          <input type="text" maxLength={300} value={businessSettingsSaleFooter} placeholder={t('settings.saleFooterPlaceholder')} disabled={!settingsReady || !owner} aria-invalid={Boolean(settingsFieldErrors.invoice_footer_note)} onChange={(e) => setBusinessSettingsSaleFooter(e.target.value)} className="min-h-11 w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60" />
                          {settingsFieldErrors.invoice_footer_note && (<span role="alert" className="text-sm font-medium text-destructive">{settingsFieldErrors.invoice_footer_note}</span>)}
                        </label>
                        <label className="flex min-w-0 flex-col gap-2 text-sm">
                          <span className="font-medium text-foreground">{t('settings.purchaseFooterText')}</span>
                          <input type="text" maxLength={300} value={businessSettingsPurchaseFooter} placeholder={t('settings.purchaseFooterPlaceholder')} disabled={!settingsReady || !owner} aria-invalid={Boolean(settingsFieldErrors.purchase_footer_note)} onChange={(e) => setBusinessSettingsPurchaseFooter(e.target.value)} className="min-h-11 w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60" />
                          {settingsFieldErrors.purchase_footer_note && (<span role="alert" className="text-sm font-medium text-destructive">{settingsFieldErrors.purchase_footer_note}</span>)}
                        </label>
                      </div>
                      <p className="text-xs text-muted-foreground">{t('settings.invoiceFooterHint')}</p>
                    </div>
                  </div>
                </div>
              )}

              {settingsPage === "profile" && renderSettingsSaveBar("profile")}

              {settingsPage === "backup" && (
                <div className="space-y-4">
                  <div className="rounded-2xl border border-border bg-card p-4 shadow-workspace-card sm:p-5">
                    <p className="text-sm text-muted-foreground">{t('backup.webHint')}</p>
                    {owner ? (
                      <div className="mt-4 flex flex-wrap gap-3">
                        <button type="button" disabled={backupBusy}
                          onClick={() => { void (async () => {
                            setBackupBusy(true);
                            try {
                              const res = await cloudFetch("/api/identity/organization/backup");
                              if (!res.ok) throw new Error("backup");
                              const blob = await res.blob();
                              // Read the manifest back so the last-3 list
                              // shows the file's real verified state
                              // (skipped tables mean not fully verified).
                              let verified = false; let skipped = 0;
                              try {
                                const parsed = JSON.parse(await blob.text()) as { verified?: unknown; skippedTables?: unknown };
                                skipped = Array.isArray(parsed.skippedTables) ? parsed.skippedTables.length : 0;
                                verified = parsed.verified === true && skipped === 0;
                              } catch { verified = false; }
                              setBackupHistory((prev) => {
                                const next = [{ at: new Date().toISOString(), size: blob.size, verified, skipped }, ...prev].slice(0, 3);
                                try { window.localStorage.setItem("aankh-backup-history", JSON.stringify(next)); } catch { /* list is best-effort */ }
                                return next;
                              });
                              const url = URL.createObjectURL(blob);
                              const a = document.createElement("a");
                              a.href = url; a.download = `aankh-backup-${new Date().toISOString().slice(0, 10)}.json`;
                              a.click(); URL.revokeObjectURL(url);
                              showSettingsToast(verified ? "success" : "error", t(verified ? 'backup.downloaded' : 'backup.downloadedNotVerified'));
                            } catch { setBusinessSettingsError(t('backup.exportFailed')); }
                            setBackupBusy(false);
                          })(); }}
                          className="bs-inline-action min-h-11 rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-primary-foreground transition hover:bg-primary-hover disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          <Download aria-hidden="true" className="size-4"/> {t('backup.webExport')}
                        </button>
                        {!restorePreWarn && (
                        <button type="button" disabled={backupBusy} onClick={() => setRestorePreWarn(true)} className="inline-flex min-h-11 items-center rounded-xl border border-input px-5 py-2.5 text-sm font-semibold text-foreground transition hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">
                          <Upload aria-hidden="true" className="me-2 size-4"/> {t('backup.webRestore')}
                        </button>)}
                        {restorePreWarn && (
                        <span className="flex w-full flex-col gap-3 rounded-xl border border-warning/40 bg-warning-light p-4">
                          <span className="flex items-start gap-2 text-sm font-semibold text-foreground"><ShieldAlert aria-hidden="true" className="size-5 shrink-0"/>{t('backup.restorePreWarning')}</span>
                          <span className="flex flex-wrap gap-3">
                        <label className="inline-flex min-h-11 cursor-pointer items-center rounded-xl bg-destructive px-5 py-2.5 text-sm font-bold text-destructive-foreground transition hover:opacity-90 focus-within:outline-none focus-within:ring-2 focus-within:ring-ring">
                          <Upload aria-hidden="true" className="me-2 size-4"/> {t('backup.restoreChooseFile')}
                          <input type="file" accept="application/json,.json" className="sr-only" disabled={backupBusy}
                            onChange={(e) => { void (async () => {
                              const file = e.target.files?.[0]; e.target.value = "";
                              if (!file) return;
                              try {
                                const parsed = JSON.parse(await file.text());
                                const tables = parsed?.tables ?? {};
                                const totalRows = Object.values(tables).reduce((n: number, rows: unknown) => n + (Array.isArray(rows) ? rows.length : 0), 0);
                                if (parsed?.format !== "aankh-web-backup-v1" || parsed?.verified !== true
                                  || typeof parsed?.exportedAt !== "string" || !parsed?.organization?.id) {
                                  setBusinessSettingsError(t('backup.restoreInvalid')); return;
                                }
                                setWebRestoreConfirmed(false);
                                setWebRestorePending({ backup: parsed, exportedAt: parsed.exportedAt, totalRows });
                              } catch { setBusinessSettingsError(t('backup.restoreInvalid')); }
                            })(); }} />
                        </label>
                          <button type="button" onClick={() => setRestorePreWarn(false)} className="min-h-11 rounded-xl border border-input px-5 py-2.5 text-sm font-semibold text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{t('common.cancel')}</button>
                          </span>
                        </span>)}
                        {desktop && (
                          <>
                            <button type="button" onClick={() => void handleExportBackup()} disabled={backupBusy}
                              className="min-h-11 rounded-xl border border-input px-5 py-2.5 text-sm font-semibold text-foreground transition hover:bg-muted disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{t('backup.export')}</button>
                            <button type="button" onClick={() => void handleRestoreBackup()} disabled={backupBusy}
                              className="min-h-11 rounded-xl border border-input px-5 py-2.5 text-sm font-semibold text-foreground transition hover:bg-muted disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{t('backup.restore')}</button>
                          </>
                        )}
                      </div>
                    ) : (
                      <p className="mt-3 text-sm text-muted-foreground">{t('settings.readOnlyOwner')}</p>
                    )}
                    {webRestorePending && owner && (
                      <div className="bs-restore-warning mt-4 rounded-xl border border-warning/40 bg-warning-light p-4">
                        <p className="bs-warning-title text-sm font-semibold text-foreground">
                          <ShieldAlert aria-hidden="true" className="size-5 shrink-0"/> {t('backup.restoreWarning').replace('{date}', fmtWhen(webRestorePending.exportedAt)).replace('{rows}', String(webRestorePending.totalRows))}
                        </p>
                        <label className="mt-3 flex min-h-11 cursor-pointer items-center gap-3 text-sm text-foreground">
                          <input type="checkbox" checked={webRestoreConfirmed} disabled={backupBusy}
                            onChange={(e) => setWebRestoreConfirmed(e.target.checked)} className="h-5 w-5 shrink-0" />
                          {t('backup.restoreConfirm')}
                        </label>
                        <div className="mt-3 flex flex-wrap gap-3">
                          <button type="button" disabled={backupBusy || !webRestoreConfirmed}
                            onClick={() => { void (async () => {
                              setBackupBusy(true);
                              try {
                                // Auto-backup current data FIRST; abort if it fails.
                                const cur = await cloudFetch("/api/identity/organization/backup");
                                if (!cur.ok) throw new Error("auto-backup");
                                const blob = await cur.blob();
                                const url = URL.createObjectURL(blob);
                                const a = document.createElement("a");
                                a.href = url; a.download = `aankh-before-restore-${new Date().toISOString().slice(0, 10)}.json`;
                                a.click(); URL.revokeObjectURL(url);
                                const res = await cloudFetch("/api/identity/organization/backup/restore", {
                                  method: "POST",
                                  headers: { "Content-Type": "application/json" },
                                  body: JSON.stringify({ backup: webRestorePending.backup, confirmReplace: true, confirmExportedAt: webRestorePending.exportedAt }),
                                });
                                const data = await res.json().catch(() => null);
                                if (!res.ok) throw new Error(data?.error || "restore");
                                showSettingsToast("success", t('backup.restoredWeb'));
                                window.setTimeout(() => window.location.reload(), 1200);
                              } catch (err: unknown) {
                                const msg = err instanceof Error ? err.message : "";
                                setBusinessSettingsError(msg && msg !== "restore" && msg !== "auto-backup" ? msg : t('backup.restoreFailed'));
                                setBackupBusy(false);
                              }
                            })(); }}
                            className="min-h-11 rounded-xl bg-destructive px-5 py-2.5 text-sm font-bold text-destructive-foreground transition hover:opacity-90 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                            {t('backup.restoreNow')}
                          </button>
                          <button type="button" disabled={backupBusy}
                            onClick={() => { setWebRestorePending(null); setWebRestoreConfirmed(false); }}
                            className="min-h-11 rounded-xl border border-input px-5 py-2.5 text-sm font-semibold text-foreground transition hover:bg-muted disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                            {t('common.cancel')}
                          </button>
                        </div>
                      </div>
                    )}
                    {backupLegacyPending && owner && (
                      <button type="button" onClick={() => void handleRestoreBackup(true)} disabled={backupBusy}
                        className="mt-3 min-h-11 rounded-xl border border-input px-5 py-2.5 text-sm font-semibold text-foreground transition hover:bg-muted disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{t('backup.restoreLegacyConfirm')}</button>
                    )}
                    {backupBusy && <p className="mt-3 text-sm text-muted-foreground">{t('backup.working')}</p>}
                  </div>
                  <div className="rounded-2xl border border-border bg-card p-4 shadow-workspace-card sm:p-5">
                    <h4 className="text-base font-bold text-foreground">{t('backup.recent')}</h4>
                    {backupHistory.length === 0 ? (
                      <p className="mt-1 text-sm text-muted-foreground">{t('backup.recentEmpty')}</p>
                    ) : (
                      <ul className="mt-2 space-y-1">
                        {backupHistory.map((entry) => (
                          <li key={entry.at} className="flex min-w-0 flex-wrap items-center justify-between gap-2 text-sm">
                            <span className="text-foreground">{fmtWhen(entry.at)}</span>
                            <span className="tabular-nums text-muted-foreground">
                              {entry.size >= 1048576 ? `${(entry.size / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(entry.size / 1024))} KB`}
                              {" · "}{entry.verified ? t('backup.verified') : t('backup.notVerified')}
                            </span>
                            {!entry.verified && <span className="w-full text-xs text-warning">{entry.skipped ? t('backup.notVerifiedSkipped').replace('{count}', String(entry.skipped)) : t('backup.notVerifiedReason')} {t('backup.reverifyHint')}</span>}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              )}

              {settingsPage === "drawer" && (
                <div className="space-y-4">
                  {owner && (
                    <div className="bs-section-card operations-controls space-y-4">
                      <label className="flex flex-col gap-2 text-sm text-foreground/80">
                        <span className="bs-toggle-row flex min-h-11 items-center gap-3">
                          <input type="checkbox" checked={businessSettingsDrawerNoSaleStaffAllowed} disabled={!settingsReady} onChange={(e) => { if (e.target.checked && !window.confirm(t('settings.drawerNoSaleStaffHint'))) return; setBusinessSettingsDrawerNoSaleStaffAllowed(e.target.checked); }} className="h-5 w-5 shrink-0" />
                          {t('settings.drawerNoSaleStaff')}
                        </span>
                        <span className="text-xs text-muted-foreground/80">{t('settings.drawerNoSaleStaffHint')}</span>
                      </label>
                    </div>
                  )}
              {renderSettingsSaveBar("drawer")}
          {owner && (
            <div className="mt-2 min-w-0 rounded-2xl border border-border bg-card p-4 shadow-workspace-card sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-base font-bold text-foreground">{t('drawer.activityTitle')}</h3>
                <button
                  type="button"
                  onClick={() => void fetchDrawerEvents()}
                  disabled={drawerEventsLoading}
                  className="bs-inline-action min-h-11 rounded-lg border border-input px-3 text-sm font-medium disabled:opacity-50"
                >
                  <RefreshCw aria-hidden="true" className="size-4"/> {t('drawer.refresh')}
                </button>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">{t('drawer.activityHint')}</p>
              <div className="bs-drawer-filters mt-3 flex flex-wrap gap-3">
                <label className="flex flex-col gap-1 text-sm text-foreground/80">
                  <span>{t('drawer.filterType')}</span>
                  <select
                    value={drawerEventTypeFilter}
                    onChange={(e) => setDrawerEventTypeFilter(e.target.value)}
                    className="min-h-11 rounded border border-border bg-background px-3 py-2"
                  >
                    <option value="">{t('drawer.filterAll')}</option>
                    <option value="cash-sale">{t('drawer.eventCashSale')}</option>
                    <option value="cash-refund">{t('drawer.eventCashRefund')}</option>
                    <option value="no-sale">{t('drawer.eventNoSale')}</option>
                    <option value="pay-in">{t('drawer.eventPayIn')}</option>
                    <option value="drop">{t('drawer.eventDrop')}</option>
                    <option value="test">{t('drawer.eventTest')}</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-sm text-foreground/80">
                  <span>{t('drawer.filterResult')}</span>
                  <select
                    value={drawerEventResultFilter}
                    onChange={(e) => setDrawerEventResultFilter(e.target.value)}
                    className="min-h-11 rounded border border-border bg-background px-3 py-2"
                  >
                    <option value="">{t('drawer.filterAll')}</option>
                    <option value="sent">{t('drawer.resultSent')}</option>
                    <option value="failed">{t('drawer.resultFailed')}</option>
                  </select>
                </label>
              </div>
              <p className="mt-3 text-sm font-medium text-foreground">
                {t('drawer.noSaleCount').replace('{count}', String(countNoSaleEvents(filterDrawerEvents(drawerEvents, { eventType: drawerEventTypeFilter || null, result: drawerEventResultFilter || null }))))}{(drawerEventTypeFilter || drawerEventResultFilter) ? ` · ${t('drawer.totalsFiltered')}` : ` · ${t('drawer.totalsAll')}`}
              </p>
              {(() => { const sum = summarizeDrawerEvents(filterDrawerEvents(drawerEvents, { eventType: drawerEventTypeFilter || null, result: drawerEventResultFilter || null })); return (
                <div className="bs-drawer-totals mt-3 grid grid-cols-3 gap-3">
                  <div className="rounded-xl bg-muted p-3"><div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{t('drawer.cashIn')}</div><div className="text-sm font-bold tabular-nums text-foreground">{formatBooksMoney(sum.cashIn)}</div></div>
                  <div className="rounded-xl bg-muted p-3"><div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{t('drawer.cashOut')}</div><div className="text-sm font-bold tabular-nums text-foreground">{formatBooksMoney(sum.cashOut)}</div></div>
                  <div className="rounded-xl bg-muted p-3"><div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{t('drawer.net')}</div><div className="text-sm font-bold tabular-nums text-foreground">{formatBooksMoney(sum.net)}</div></div>
                </div> ); })()}
              {(() => {
                const visibleDrawerEvents = filterDrawerEvents(drawerEvents, {
                  eventType: drawerEventTypeFilter || null,
                  result: drawerEventResultFilter || null,
                });
                const drawerEventLabels: Record<string, string> = {
                  "cash-sale": t('drawer.eventCashSale'),
                  "cash-refund": t('drawer.eventCashRefund'),
                  "no-sale": t('drawer.eventNoSale'),
                  "pay-in": t('drawer.eventPayIn'),
                  "drop": t('drawer.eventDrop'),
                  "test": t('drawer.eventTest'),
                };
                const drawerReasonLabels: Record<string, string> = {
                  "making-change": t('drawer.reasonMakingChange'),
                  "counting-drawer": t('drawer.reasonCounting'),
                  "pay-in": t('drawer.reasonPayIn'),
                  "pay-out": t('drawer.reasonPayOut'),
                  "other": t('drawer.reasonOther'),
                };
                if (!visibleDrawerEvents.length) {
                  return <p className="mt-3 text-sm text-muted-foreground">{drawerEvents.length ? t('drawer.noMatchingEvents') : t('drawer.noEvents')}</p>;
                }
                return (
                  <ul className="mt-3 space-y-2">
                    {visibleDrawerEvents.map((row, index) => {
                      const isIn = row.event_type === "cash-sale" || row.event_type === "pay-in";
                      const isOut = row.event_type === "cash-refund" || row.event_type === "drop";
                      return (
                        <li key={row.id ?? `pending-${index}`} className={`flex min-w-0 flex-wrap items-center gap-3 rounded-xl border px-4 py-3 ${row.result === "failed" || row.event_type === "no-sale" ? "border-warning/20 bg-warning/5" : "border-border bg-muted/30"}`}>
                          <span className="min-w-0 flex-1">
                            <span className="block break-words text-sm font-bold text-foreground">
                              {drawerEventLabels[row.event_type] ?? row.event_type}
                              {row.amount != null ? ` · ${isOut ? "−" : isIn ? "+" : ""}${formatBooksMoney(Math.abs(row.amount))}` : ""}
                            </span>
                            <span className="mt-0.5 block break-words text-xs text-muted-foreground">
                              {[row.actor_name ?? "", row.reason_code ? drawerReasonLabels[row.reason_code] ?? row.reason_code : "", row.reason_note ?? "", row.error ?? ""].filter(Boolean).join(" · ")}
                            </span>
                          </span>
                          <span className="shrink-0 text-end text-xs text-muted-foreground">
                            <span className="block">{row.pending ? t('drawer.pendingSync') : row.created_at ? fmtWhen(row.created_at) : ""}</span>
                            <span className={`block font-semibold ${row.result === "failed" ? "text-destructive" : "text-success"}`}>{row.result === "failed" ? t('drawer.resultFailed') : t('drawer.resultSent')}</span>
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                );
              })()}
            </div>
          )}
                </div>
              )}
            </div>
          )}
            </div>
          </div>
        </section>
  );
}

/** The existing dirty-state controls, shared with the isolated browser fixture. */
export function BusinessSettingsSaveBar({saving, saveDisabled, onDiscard, onSave}: {saving: boolean; saveDisabled: boolean; onDiscard: () => void; onSave: () => void}) {
  const { t } = useRegional();
  return (
      <div
        data-testid="settings-save-bar"
        data-context-help-skip=""
        className="bs-save-bar animate-settingsToast sticky bottom-3 z-40 flex items-center gap-2 rounded-2xl border border-border bg-card p-2.5 ps-4 shadow-workspace-card-hover sm:bottom-5"
      >
        <span aria-hidden className="size-2 shrink-0 rounded-full bg-warning" />
        <span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">
          {t('settings.unsavedChanges')}
        </span>
        <button
          type="button"
          onClick={onDiscard}
          disabled={saving}
          className="min-h-11 shrink-0 rounded-lg px-3 text-sm font-semibold text-muted-foreground transition hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        >
          {t('settings.discard')}
        </button>
        <button
          type="button"
          onClick={onSave}
          disabled={saveDisabled}
          className="min-h-11 shrink-0 rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground transition hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        >
          {saving ? t('common.saving') : t('settings.saveChanges')}
        </button>
      </div>
  );
}
