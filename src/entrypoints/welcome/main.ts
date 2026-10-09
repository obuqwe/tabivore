import { mount } from 'svelte';
import { installErrorLogging } from '@/lib/error-log';
import { initLocale } from '@/lib/page-locale.svelte';
import { t } from '@/lib/t';
import { initTheme } from '@/lib/theme';
import App from './App.svelte';
import '../options/app.css';

installErrorLogging('welcome');
initTheme();
await initLocale(() => t('welcome.title'));

export default mount(App, { target: document.getElementById('app')! });
