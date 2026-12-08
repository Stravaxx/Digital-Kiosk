import DefaultTheme from 'vitepress/theme';
import { h } from 'vue';
import LanguageSelector from './LanguageSelector.vue';
import './custom.css';

export default {
  ...DefaultTheme,
  Layout: () =>
    h(DefaultTheme.Layout, null, {
      'nav-bar-content-after': () => h(LanguageSelector)
    })
};
