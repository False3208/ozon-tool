import { createApp, h } from 'vue';
import { ElConfigProvider } from 'element-plus';
import zhCn from 'element-plus/es/locale/lang/zh-cn';
import { installElementComponents } from './element-components';
import './style.css';
import App from './App.vue';
const app = createApp({
  render: () => h(ElConfigProvider, { locale: zhCn }, () => h(App)),
});
installElementComponents(app);
app.mount('#app');
