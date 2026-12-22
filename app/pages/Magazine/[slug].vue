<script setup lang="ts">
import { magazinePath } from '~~/core/public-routes'
import { articlePath, otherArticleLanguage } from "~~/core/Magazine/articles";
import { parseAdBlock } from "~~/core/Magazine/directives";
import { resolveMediaUrl } from "~~/core/Magazine/media";
import { pageTitle } from "~~/core/page-title";
import type { AppLocale } from "~~/core/prefs";

definePageMeta({ path: "/Magazine/:edition(en)?/:slug" });

/**
 * Magazine article page (layout inspired by news sites, themed by Telepatty):
 * title → metadata (category / date / reading time / author) → cover → body.
 * Plus: reading progress bar, share (Web Share API with copy fallback), back to
 * list, related by category, prev/next, wide-screen sidebar (5 newest + the ad
 * slot from the body's #ad block) and per-article SEO head.
 *
 * Honest limitation: with ssr:false the page is client-rendered — crawlers that
 * execute JS see the content, but social scrapers do not. See content/README.md.
 */
const route = useRoute();
const router = useRouter();
const { t } = useI18n();
const fmt = useFormat();
const settings = useSettingsStore();
const toast = useToast();
const baseURL = useRuntimeConfig().app.baseURL || "/";

const slug = computed(() => String(route.params.slug ?? ""));
const language = computed<AppLocale>(() => String(route.params.edition ?? "").toLowerCase() === "en" ? "en" : "fa");
const rz = useMagazine(language);
const article = computed(() => rz.findArticle(slug.value, language.value));
const alternate = computed(() => rz.findArticle(slug.value, otherArticleLanguage(language.value)));
const alternateLabel = computed(() => t(language.value === "fa" ? "Magazine.readEnglish" : "Magazine.readPersian"));
const category = computed(() =>
  article.value?.categoryId
    ? rz.categories.value.find((c) => c.id === article.value!.categoryId)
    : undefined,
);
const categoryName = computed(() =>
  category.value
    ? settings.language === "fa"
      ? category.value.nameFa
      : category.value.nameEn
    : article.value
      ? t("Magazine.uncategorized")
      : "",
);
const chipStyle = computed(() =>
  category.value?.color
    ? { color: category.value.color, borderColor: `${category.value.color}55` }
    : undefined,
);
const nav = computed(() => rz.neighbours(slug.value));
const relatedList = computed(() =>
  rz.related(slug.value, article.value?.categoryId ?? null),
);

/** first #ad block of the body → sidebar ad slot on wide screens */
const sidebarAd = computed(() => {
  const b = article.value?.blocks.find((x) => x.name === "ad");
  if (!b) return null;
  const ad = parseAdBlock(b.lines);
  return {
    url: ad.url,
    image: ad.image ? resolveMediaUrl(ad.image, baseURL) : null,
    label: ad.label,
    alt: ad.alt,
  };
});

/* --------------------------- reading progress --------------------------- */
const progress = ref(0);
const reader = ref<HTMLElement | null>(null);
const effectEnabled = useVisualEffects();
let rafId = 0;
function onScroll(): void {
  cancelAnimationFrame(rafId);
  rafId = requestAnimationFrame(() => {
    const el = reader.value;
    if (!el) return;
    const max = el.scrollHeight - el.clientHeight;
    progress.value = max > 0 ? Math.min(1, el.scrollTop / max) : 1;
  });
}
onMounted(onScroll);
watch(article, onScroll, { flush: "post" });
useResizeObserver(reader, onScroll);
onBeforeUnmount(() => {
  cancelAnimationFrame(rafId);
});

/* --------------------------------- share --------------------------------- */
const origin = useRuntimeConfig().public.siteOrigin;
const urlFor = (locale: AppLocale) => `${origin}${baseURL.replace(/\/$/, "")}${articlePath(slug.value, locale)}`;
const shareUrl = computed(() => urlFor(language.value));
async function share(): Promise<void> {
  if (!article.value) return;
  const payload = {
    title: article.value.title,
    text: article.value.description || article.value.title,
    url: shareUrl.value,
  };
  if (typeof navigator.share === "function") {
    await navigator.share(payload).catch(() => {});
    return;
  }
  await navigator.clipboard?.writeText(shareUrl.value).catch(() => {});
  toast.add({ title: t("Magazine.copied"), color: "neutral" });
}

/* --------------------------------- head ---------------------------------- */
const absoluteCover = computed(() =>
  article.value?.cover && origin
    ? `${origin}${article.value.cover}`
    : undefined,
);
/* the tab while the raw chunk is still loading: the magazine title («مجله —
   Telepatty»), i.e. the same head the list page and the build-time SEO tag ship */
useHead(() => {
  const a = article.value;
  if (!a) return {
    title: pageTitle(t("Magazine.title"), t("app.name")),
    meta: alternate.value ? [{ name: "robots", content: "noindex" }] : [],
  };
  return {
    title: a.title,
    meta: [
      { name: "description", content: a.description || a.title },
      { property: "og:title", content: a.title },
      { property: "og:description", content: a.description || a.title },
      { property: "og:type", content: "article" },
      { property: "og:locale", content: a.language === "fa" ? "fa_IR" : "en_US" },
      { property: "og:url", content: shareUrl.value },
      ...(absoluteCover.value
        ? [{ property: "og:image", content: absoluteCover.value }]
        : []),
      {
        name: "twitter:card",
        content: absoluteCover.value ? "summary_large_image" : "summary",
      },
      { name: "twitter:title", content: a.title },
      { name: "twitter:description", content: a.description || a.title },
      ...(absoluteCover.value
        ? [{ name: "twitter:image", content: absoluteCover.value }]
        : []),
    ],
    link: [
      { rel: "canonical", href: shareUrl.value },
      ...(alternate.value ? [a.language, alternate.value.language].map((locale) => ({
        rel: "alternate" as const, hreflang: locale, href: urlFor(locale),
      })) : []),
    ],
  };
});

/* unknown slug once loaded → back to the list */
watch([rz.loading, article, alternate], ([isLoading, current, other]) => {
  if (!isLoading && !current && !other) void router.replace(magazinePath(language.value));
}, { immediate: true });
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <!-- Keep both controls outside the scrollport so article text cannot paint behind them. -->
    <div class="relative z-20 h-0.5 shrink-0 bg-(--tp-bg)">
      <div
        class="relative h-full bg-(--tp-accent)"
        :style="{ width: `${Math.round(progress * 100)}%` }"
      />
      <CanvasEffect
        v-if="article && effectEnabled('blaze')"
        name="blaze"
        :style="{ '--read': Math.round(progress * 100) + '%' }"
      />
    </div>

    <div v-if="article && !rz.loading.value" class="shrink-0 bg-(--tp-bg)">
      <div class="mx-auto w-full max-w-6xl px-3">
        <div class="flex max-w-3xl items-center justify-between gap-2 py-1">
          <BackLink :to="magazinePath(language)" :label="t('Magazine.backToList')" />
          <UButton
            variant="ghost"
            icon="i-lucide-share-2"
            :label="t('Magazine.share')"
            class="min-h-11"
            @click="share"
          />
        </div>
      </div>
    </div>

    <div
      ref="reader"
      class="relative min-h-0 flex-1 overflow-y-auto tp-nav-scroll overscroll-contain"
      :class="{ '[mask-image:linear-gradient(transparent_4px,black_16px)]': progress > 0 }"
      @scroll.passive="onScroll"
    >
      <div class="max-w-6xl w-full mx-auto p-3">
        <div
          v-if="rz.loading.value"
          class="flex flex-col gap-3 max-w-3xl mx-auto"
        >
          <div class="tp-panel aspect-[16/9] animate-pulse" />
          <div class="tp-panel h-8 animate-pulse" />
          <div class="tp-panel h-40 animate-pulse" />
        </div>

        <section v-else-if="!article && alternate" class="tp-panel max-w-xl mx-auto p-4 flex flex-col gap-3">
          <h1 class="text-xl font-bold" :lang="alternate.language" :dir="alternate.language === 'fa' ? 'rtl' : 'ltr'">
            {{ alternate.title }}
          </h1>
          <p class="text-sm text-muted">{{ t(language === 'fa' ? 'Magazine.noPersian' : 'Magazine.noEnglish') }}</p>
          <UButton
            :to="articlePath(alternate.slug, alternate.language)"
            :hreflang="alternate.language"
            :label="alternateLabel"
            class="w-fit"
          />
          <BackLink :to="magazinePath(language)" :label="t('Magazine.backToList')" />
        </section>

        <div v-else-if="article" class="flex gap-6 items-start">
          <article class="flex-1 min-w-0 max-w-3xl flex flex-col gap-4">
            <!-- title first, then metadata -->
            <h1 class="text-2xl font-bold leading-tight" :lang="language" :dir="language === 'fa' ? 'rtl' : 'ltr'">{{ article.title }}</h1>

            <div
              class="flex flex-wrap items-center gap-x-3 gap-y-1 tp-mono text-[11px] text-dimmed"
            >
              <span
                v-if="article.categoryId"
                class="px-1.5 py-0.5 rounded border"
                :style="chipStyle"
                >{{ categoryName }}</span
              >
              <span>{{ fmt.day(article.date) }}</span>
              <span>{{
                fmt.digits(t("Magazine.minutes", { n: article.readingMinutes }))
              }}</span>
              <span v-if="article.author">{{
                t("Magazine.byAuthor", { name: article.author })
              }}</span>
              <NuxtLink
                v-if="alternate"
                :to="articlePath(alternate.slug, alternate.language)"
                :hreflang="alternate.language"
                class="text-primary underline underline-offset-2"
              >{{ alternateLabel }}</NuxtLink>
            </div>

            <!-- cover -->
            <div
              v-if="article.cover"
              class="relative aspect-[16/9] rounded-(--ui-radius) overflow-hidden bg-(--tp-panel) border border-(--tp-border)"
            >
              <img
                :src="article.cover"
                :alt="article.title"
                class="absolute inset-0 size-full object-cover"
                decoding="async"
              />
            </div>

            <!-- body blocks -->
            <div :lang="language" :dir="language === 'fa' ? 'rtl' : 'ltr'">
              <RzBlocks :blocks="article.blocks" />
            </div>

            <!-- tags -->
            <div v-if="article.tags.length" class="flex flex-wrap gap-1.5 pt-1">
              <UBadge
                v-for="tag in article.tags"
                :key="tag"
                color="neutral"
                variant="subtle"
                size="sm"
                class="tp-mono"
              >
                <UIcon name="i-lucide-tag" class="me-1" />{{ tag }}
              </UBadge>
            </div>

            <!-- related by category -->
            <section
              v-if="relatedList.length"
              class="flex flex-col gap-2 pt-4 border-t border-(--tp-border)"
            >
              <h2
                class="tp-mono text-[11px] uppercase tracking-widest text-dimmed"
              >
                {{ t("Magazine.related") }}
              </h2>
              <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <RzArticleCard
                  v-for="a in relatedList"
                  :key="a.slug"
                  :article="a"
                  :language="language"
                  :category="
                    rz.categories.value.find((c) => c.id === a.categoryId)
                  "
                />
              </div>
            </section>

            <!-- prev / next -->
            <nav class="flex gap-2 pt-4 border-t border-(--tp-border)">
              <NuxtLink
                v-if="nav.prev"
                :to="articlePath(nav.prev.slug, language)"
                class="tp-panel p-2 flex-1 min-w-0 flex flex-col hover:border-(--tp-accent)/60 transition-colors"
              >
                <span
                  class="tp-mono text-[10px] text-dimmed inline-flex items-center gap-1"
                  ><UIcon name="i-lucide-arrow-left" class="rtl:rotate-180" />{{
                    t("Magazine.prev")
                  }}</span
                >
                <span class="text-xs font-medium truncate" :lang="nav.prev.language" dir="auto">{{
                  nav.prev.title
                }}</span>
              </NuxtLink>
              <NuxtLink
                v-if="nav.next"
                :to="articlePath(nav.next.slug, language)"
                class="tp-panel p-2 flex-1 min-w-0 flex flex-col items-end text-end hover:border-(--tp-accent)/60 transition-colors"
              >
                <span
                  class="tp-mono text-[10px] text-dimmed inline-flex items-center gap-1"
                  >{{ t("Magazine.next")
                  }}<UIcon name="i-lucide-arrow-right" class="rtl:rotate-180"
                /></span>
                <span class="text-xs font-medium truncate" :lang="nav.next.language" dir="auto">{{
                  nav.next.title
                }}</span>
              </NuxtLink>
            </nav>
          </article>

          <!-- wide screens only: 5 newest + ad slot (from the body's #ad block) -->
          <aside
            class="hidden xl:flex w-64 shrink-0 flex-col gap-3 sticky top-16"
          >
            <h2 class="tp-mono text-[11px] uppercase tracking-widest text-dimmed">
              {{ t("Magazine.newest") }}
            </h2>
            <NuxtLink
              v-for="a in rz.newest.value"
              :key="a.slug"
              :to="articlePath(a.slug, language)"
              class="tp-panel p-2 flex gap-2 items-center hover:border-(--tp-accent)/60 transition-colors"
              :class="a.slug === article.slug ? 'border-(--tp-accent)/60' : ''"
            >
              <div
                class="size-12 rounded overflow-hidden bg-(--tp-panel) border border-(--tp-border) shrink-0"
              >
                <img
                  v-if="a.cover"
                  :src="a.cover"
                  :alt="a.title"
                  class="size-full object-cover"
                  loading="lazy"
                  decoding="async"
                />
              </div>
              <div class="min-w-0">
                <p class="text-xs font-medium leading-snug line-clamp-2" :lang="a.language" dir="auto">
                  {{ a.title }}
                </p>
                <p class="tp-mono text-[10px] text-dimmed">
                  {{ fmt.day(a.date) }}
                </p>
              </div>
            </NuxtLink>

            <div
              v-if="sidebarAd"
              class="tp-panel p-3 flex flex-col gap-2 border-dashed"
            >
              <p
                class="tp-mono text-[10px] uppercase tracking-widest text-dimmed"
              >
                {{ t("Magazine.adLabel") }}
              </p>
              <a
                :href="sidebarAd.url"
                target="_blank"
                rel="sponsored noopener"
                class="block min-w-0"
              >
                <img
                  v-if="sidebarAd.image"
                  :src="sidebarAd.image"
                  :alt="sidebarAd.alt || t('Magazine.adLabel')"
                  class="w-full rounded-(--ui-radius) object-cover"
                  loading="lazy"
                  decoding="async"
                />
                <span v-else class="text-sm underline decoration-dotted">{{
                  sidebarAd.label || sidebarAd.url
                }}</span>
              </a>
            </div>
          </aside>
        </div>
      </div>
    </div>
  </div>
</template>
