import { createApp } from 'vue';
import 'highlight.js/styles/github-dark-dimmed.css';
import './styles/main.css';
import '../docs/design/vue.css';
import './styles/relay-app.css';
import App from './App.vue';
import { initTheme } from './store';

initTheme();
createApp(App).mount('#app');
