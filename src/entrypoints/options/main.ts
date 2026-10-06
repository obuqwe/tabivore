import { mount } from 'svelte';
import { installErrorLogging } from '@/lib/error-log';
import { initLocale } from '@/lib/page-locale.svelte';
import { t } from '@/lib/t';
import { initTheme } from '@/lib/theme';
import App from './App.svelte';
import './app.css';

installErrorLogging('options');
initTheme();
// Texts are read while the page renders, so the chosen language has to be known first.
await initLocale(() => t('options.title'));

export default mount(App, { target: document.getElementById('app')! });
