<script setup lang="ts">
import { computed, ref } from 'vue';
import { useData, useRouter, withBase } from 'vitepress';

const translatedRoutes: Record<string, string> = {
  '/': '/en/',
  '/guide/overview': '/en/guide/overview',
  '/guide/product-overview': '/en/guide/product-overview',
  '/guide/installation': '/en/guide/installation',
  '/guide/user-manual': '/en/guide/user-manual',
  '/guide/manual/': '/en/guide/manual/',
  '/guide/manual/rooms': '/en/guide/manual/rooms',
  '/guide/manual/calendar': '/en/guide/manual/calendar',
  '/guide/manual/layouts': '/en/guide/manual/layouts',
  '/guide/player-pairing': '/en/guide/player-pairing',
  '/reference/api': '/en/reference/api'
};

const { page } = useData();
const router = useRouter();
const notice = ref('');
let noticeTimer: ReturnType<typeof setTimeout> | undefined;

const sourcePath = computed(() => {
  const relativePath = page.value.relativePath.replace(/\.md$/, '');
  const path = relativePath.replace(/\/index$/, '/');
  if (path === 'index') return '/';
  return `/${path}`;
});

const isEnglish = computed(() => sourcePath.value.startsWith('/en/'));

function frenchPathFor(englishPath: string): string | undefined {
  return Object.entries(translatedRoutes).find(([, target]) => target === englishPath)?.[0];
}

function navigateTo(path: string) {
  router.go(withBase(path));
}

function changeLanguage(language: string) {
  notice.value = '';
  if (noticeTimer) clearTimeout(noticeTimer);

  if (language === 'en') {
    const frenchPath = isEnglish.value ? frenchPathFor(sourcePath.value) : sourcePath.value;
    if (!frenchPath) return;
    const englishPath = translatedRoutes[frenchPath];

    if (!englishPath) {
      notice.value = 'This page has not been translated into English yet. You are still viewing the French page.';
      noticeTimer = setTimeout(() => (notice.value = ''), 7000);
      return;
    }

    if (sourcePath.value !== englishPath) navigateTo(englishPath);
    return;
  }

  if (isEnglish.value) {
    const frenchPath = frenchPathFor(sourcePath.value);
    navigateTo(frenchPath ?? '/');
  }
}
</script>

<template>
  <div class="docs-language-control">
    <label class="docs-language-label" for="docs-language">Language</label>
    <select
      id="docs-language"
      class="docs-language-select"
      :value="isEnglish ? 'en' : 'fr'"
      aria-label="Documentation language"
      @change="changeLanguage(($event.target as HTMLSelectElement).value)"
    >
      <option value="fr">Français</option>
      <option value="en">English</option>
    </select>
    <div v-if="notice" class="docs-language-notice" role="status" aria-live="polite">
      <span>{{ notice }}</span>
      <button type="button" aria-label="Dismiss notice" @click="notice = ''">×</button>
    </div>
  </div>
</template>
