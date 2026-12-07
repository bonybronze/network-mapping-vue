# 技术标签图标

[技术栈展示](WEB_DETECTION.md) · [文档中心](README.md)

搜索页、资产详情和任务详情通过 `TechIcon.vue` 在技术名称前显示本地 SVG。图标使用空 `alt` 和 `aria-hidden`，屏幕阅读器通过相邻文字读取名称、版本和版本冲突提示。彩色图标保留 SVG 填充，Discourse、Keycloak、Express、Next.js 等单色图标在暗色主题下通过 `tech-icon-mono` 样式保持可见。

## 来源与覆盖

当前 113 个内置技术 ID 均有本地 SVG。112 项使用品牌或产品家族图标，S3 兼容接口使用通用存储图标。图标由组件 ID 的静态映射决定。

- Simple Icons **16.0.0**：77 个 SVG；仅增加集合提供的根 `fill` 颜色，路径不变。保留 CC0 集合许可及各图标单独许可。
- Devicon **v2.17.0**：Vue.js、.NET Core，MIT；原 SVG 不变。.NET Core 仅作为 ASP.NET 家族符号，不证明使用了 ASP.NET Core。
- Element Plus 官方仓库：原 SVG 不变，MIT；来源清单记录提取时的 Git blob SHA。
- Lucide **0.468.0**：通用服务器与数据库符号，ISC，保留 Feather MIT 通知。S3 使用通用存储图标，不使用 AWS 商标表示兼容协议。
- SvelteKit 使用 Svelte 家族图标；Swagger UI 使用 Swagger 家族图标。其余未选定品牌 SVG 的组件使用通用服务器符号，未识别 ID 也采用这一回退。

完整、可部署的[来源与修改清单](../public/assets/web-technologies/manifest.json)、[许可与署名](../public/assets/web-technologies/NOTICE.md)和许可证原文随 `public/assets/web-technologies/` 一同构建，部署后可访问 `/assets/web-technologies/NOTICE.md`。图标商标属于各自权利人；图标仅表示识别到的技术，不能作为授权、认证或依赖关系的证明。

| 技术 ID | 图标 | 来源集合 | 许可 |
| --- | --- | --- | --- |
| `alpinejs` | Alpine.js | [Simple Icons 16.0.0](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/alpinedotjs.svg) | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `angular` | Angular | [Simple Icons 16.0.0](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/angular.svg) | [CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/) |
| `antd` | Ant Design | [Simple Icons 16.0.0](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/antdesign.svg) | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `apache` | Apache | [Simple Icons 16.0.0](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/apache.svg) | [Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0) |
| `apexcharts` | apexcharts | Project artwork (user-provided) | Brand logo (trademark of owner); identification use |
| `aspnet` | .NET Core (ASP.NET family) | [Devicon v2.17.0](https://github.com/devicons/devicon/blob/v2.17.0/icons/dotnetcore/dotnetcore-original.svg) | [MIT](https://opensource.org/license/mit) |
| `astro` | Astro | [Simple Icons 16.0.0](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/astro.svg) | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `bootstrap` | Bootstrap | [Simple Icons 16.0.0](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/bootstrap.svg) | [MIT](https://opensource.org/license/mit) |
| `caddy` | Caddy | [Simple Icons 16.0.0](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/caddy.svg) | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `chartjs` | Chart.js | [Simple Icons 16.0.0](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/chartdotjs.svg) | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `discuz` | discuz | Project artwork (user-provided) | Brand logo (trademark of owner); identification use |
| `docusaurus` | Docusaurus | [Simple Icons 16.0.0](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/docusaurus.svg) | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `drupal` | Drupal | [Simple Icons 16.0.0](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/drupal.svg) | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `echarts` | Apache ECharts | [Simple Icons 16.0.0](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/apacheecharts.svg) | [Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0) |
| `element-plus` | Element Plus | [Element Plus](https://github.com/element-plus/element-plus/blob/dev/docs/public/images/element-plus-logo.svg) | [MIT](https://opensource.org/license/mit) |
| `express` | Express | [Simple Icons 16.0.0](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/express.svg) | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `gatsby` | Gatsby | [Simple Icons 16.0.0](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/gatsby.svg) | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `ghost` | Ghost | [Simple Icons 16.0.0](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/ghost.svg) | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `git` | Git | [Simple Icons 16.0.0](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/git.svg) | [CC-BY-3.0](https://creativecommons.org/licenses/by/3.0/) |
| `gitlab` | GitLab | [Simple Icons 16.0.0](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/gitlab.svg) | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `grafana` | Grafana | [Simple Icons 16.0.0](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/grafana.svg) | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `gunicorn` | Gunicorn | [Simple Icons 16.0.0](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/gunicorn.svg) | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `highcharts` | highcharts | [WorldVectorLogo](https://cdn.worldvectorlogo.com/logos/highcharts.svg) | [Brand logo (trademark of owner); identification use](https://cdn.worldvectorlogo.com/logos/highcharts.svg) |
| `htmx` | htmx | [Simple Icons 16.0.0](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/htmx.svg) | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `jenkins` | Jenkins | [Simple Icons 16.0.0](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/jenkins.svg) | [CC-BY-SA-3.0](https://creativecommons.org/licenses/by-sa/3.0/) |
| `jetty` | Eclipse Jetty | [Simple Icons 16.0.0](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/eclipsejetty.svg) | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `joomla` | Joomla | [Simple Icons 16.0.0](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/joomla.svg) | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `jquery` | jQuery | [Simple Icons 16.0.0](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/jquery.svg) | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `laravel` | Laravel | [Simple Icons 16.0.0](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/laravel.svg) | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `layui` | layui | Project logo (user-provided) | Brand logo (trademark of owner); identification use |
| `lighttpd` | lighttpd | [WorldVectorLogo](https://cdn.worldvectorlogo.com/logos/lighttpd.svg) | [Brand logo (trademark of owner); identification use](https://cdn.worldvectorlogo.com/logos/lighttpd.svg) |
| `litespeed` | litespeed | [WorldVectorLogo](https://cdn.worldvectorlogo.com/logos/litespeed.svg) | [Brand logo (trademark of owner); identification use](https://cdn.worldvectorlogo.com/logos/litespeed.svg) |
| `microsoft-iis` | microsoft-iis | Project logo (user-provided) | Brand logo (trademark of owner); identification use |
| `minio` | MinIO | [Simple Icons 16.0.0](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/minio.svg) | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `nextjs` | Next.js | [Simple Icons 16.0.0](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/nextdotjs.svg) | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `nginx` | NGINX | [Simple Icons 16.0.0](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/nginx.svg) | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `nuxt` | Nuxt | [Simple Icons 16.0.0](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/nuxt.svg) | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `openresty` | openresty | Project artwork (user-provided) | Brand logo (trademark of owner); identification use |
| `php` | PHP | [Simple Icons 16.0.0](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/php.svg) | [CC-BY-SA-4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| `phpmyadmin` | phpMyAdmin | [Simple Icons 16.0.0](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/phpmyadmin.svg) | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `react` | React | [Simple Icons 16.0.0](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/react.svg) | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `s3` | Generic storage (S3 compatible) | [Lucide 0.468.0](https://github.com/lucide-icons/lucide/blob/0.468.0/icons/database.svg) | [ISC](https://opensource.org/license/isc) |
| `sveltekit` | Svelte | [Simple Icons 16.0.0](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/svelte.svg) | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `swagger-ui` | Swagger | [Simple Icons 16.0.0](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/swagger.svg) | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `thinkphp` | thinkphp | Project artwork (user-provided) | Brand logo (trademark of owner); identification use |
| `tornado` | tornado | [WorldVectorLogo](https://cdn.worldvectorlogo.com/logos/tornado.svg) | [Brand logo (trademark of owner); identification use](https://cdn.worldvectorlogo.com/logos/tornado.svg) |
| `uvicorn` | uvicorn | Project logo (user-provided) | Brand logo (trademark of owner); identification use |
| `vitepress` | VitePress | [Simple Icons 16.0.0](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/vitepress.svg) | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `vue` | Vue.js | [Devicon v2.17.0](https://github.com/devicons/devicon/blob/v2.17.0/icons/vuejs/vuejs-original.svg) | [MIT](https://opensource.org/license/mit) |
| `vuetify` | Vuetify | [Simple Icons 16.0.0](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/vuetify.svg) | [MIT](https://opensource.org/license/mit) |
| `werkzeug` | werkzeug | Project artwork (user-provided) | Brand logo (trademark of owner); identification use |
| `wordpress` | WordPress | [Simple Icons 16.0.0](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/wordpress.svg) | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) |

## 新增技术栈图标

| 技术 ID | 图标 | 来源 |
| --- | --- | --- |
| `blazor` | Blazor | [Simple Icons](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/blazor.svg) |
| `discourse` | Discourse | [Simple Icons](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/discourse.svg) |
| `fastapi` | FastAPI | [Simple Icons](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/fastapi.svg) |
| `haproxy-stats` | HAProxy 产品家族 | [HAProxy Technologies](https://cdn.haproxy.com/assets/our_logos/haproxy-icon.svg) |
| `jupyterhub` | JupyterHub | [JupyterHub Design](https://github.com/jupyterhub/design/blob/a037b7487f24e3735bd0b534d55823fedfcd8edc/assets/jupyterhub/light-background-jupyterhub-logo-square-color.svg) |
| `keycloak` | Keycloak | [Simple Icons](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/keycloak.svg) |
| `mediawiki` | MediaWiki 紧凑标志 | [Wikimedia MediaWiki](https://github.com/wikimedia/mediawiki/blob/7ac3a7e7656ed2effbc115362348b0e8e3480d36/resources/assets/mediawiki_compact.svg) |
| `moodle` | Moodle | [Simple Icons](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/moodle.svg) |
| `opensearch` | OpenSearch | [Simple Icons](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/opensearch.svg) |
| `phoenix-liveview` | Phoenix Framework 家族 | [Simple Icons](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/phoenixframework.svg) |
| `shiny` | Shiny | [Posit hex-stickers](https://github.com/rstudio/hex-stickers/blob/69528093ef59f541e5a4798dbcb00e60267e8870/SVG/shiny.svg) |
| `spring-boot-actuator` | Spring Boot 产品家族 | [Simple Icons](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/springboot.svg) |
| `traefik-dashboard` | Traefik Proxy 产品家族 | [Simple Icons](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/traefikproxy.svg) |

HAProxy Stats、Phoenix LiveView、Spring Boot Actuator 和 Traefik Dashboard 使用所属产品的品牌图标，文字标签保留具体功能名。出现 HAProxy Stats 图标的结果区域同时显示商标归属声明。 [许可证与署名](../public/assets/web-technologies/NOTICE.md)

## 维护约定

1. 优先从官方或可信图标集合提取 SVG，固定版本或记录上游文件的 blob SHA，保留来源、许可、署名和修改说明。品牌图标不可用于暗示额外识别结果。
2. 文件放入 `public/assets/web-technologies/`，同时维护 `manifest.json`、`NOTICE.md`、许可证及 `src/utils/webTechnologyIcons.js` 的静态白名单。文件名使用服务端技术 ID。
3. 只接受无脚本、无事件处理器、无外部引用的 SVG。以本地 `img` 加载，不内联原始 SVG，不使用 `v-html`，不把服务端 ID 或资源 URL 直接拼成图标路径。
4. 未知 ID、非字符串 ID 或不在白名单内的值回退为通用服务器图标；加载失败也回退。图标请求不发往第三方，页面不要求外网连接。
5. 图标在有已识别技术的 `identified/partial` 状态中显示；`pending`、`unsupported`、`unknown` 和空结果不展示旧组件图标。CSV 继续只导出文字。
6. 运行 `pnpm test:web` 和 `pnpm build`，检查摘要、展开明细、长标签、明暗主题及未知技术回退。

## 数据库类别通用符号

数据库组件优先使用静态映射中的品牌图标。品牌图标缺失或加载失败时，`category=database` 使用 `@lucide/vue` 的 `Database` 组件（Lucide ISC 许可），继承主题的文字颜色。CSV 导出使用文本标签。
