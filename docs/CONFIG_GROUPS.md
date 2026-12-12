# 组配置

入口位于「用户」tab →「组配置」，路由为 `/user/groups`。普通账号管理自己的 IP、域名、ASN、国家及地区、端口组；管理员额外管理自己的用户组。组保存在服务端，跟随账号。

页面支持搜索、类型筛选、分页、新建、查看编辑、删除和「组合预览」。保存时由后端规范化内容；非法输入、名称冲突或版本冲突均保留编辑内容。离开未保存编辑时可直接选择保存、放弃或继续编辑。

用户组是通用用户集合，不授予权限。「所有用户」使用时自动匹配，包括以后新增的用户，无需维护成员；指定用户按 ID 保存，支持跨页多选。已删除成员标记失效，禁用或锁定成员仍属于集合，由具体使用功能判断是否可参与。

域名组支持精确域名和 Punycode，按逗号、空白或换行分隔。保存时统一小写、去掉末尾点并去重；不接受 URL、IP、通配符或单标签主机名。域名最长 253 字节（不计末尾点），标签最长 63 字节。类型筛选、组选择和组合预览均支持域名组。

ASN 组复用 `TagSearchInput.vue`，支持按 ASN 号码或 AS 组织名称搜索本地 MMDB。候选显示号码和名称，添加后的标签与提交值统一为 ASN 号码。空输入显示常用 ASN 推荐，点击才会添加；已选号码去重。可直接输入 `AS13335`、`13335`，或粘贴多个号码后按回车；MMDB 不可用时仍可手工添加。未选中的名称会阻止保存，避免丢失输入或把名称当成号码。

`GroupAsnPicker.vue` 的 `v-model` 对接原有文本内容，通过 `commitPending()` 在保存前提交待添加号码、检查尚未选择的名称。点击搜索候选后保留搜索词、当前页和候选列表，不重新查询，可连续选择多个条目；已有选择时保存不会额外添加数字搜索前缀。手工添加号码后清空输入。搜索采用 250 ms 防抖、取消旧请求和响应版本检查；仅保留当前页候选。用户组选择器同样保留搜索条件，便于连续选择。

ASN 和用户选择器使用 `TagSearchInput` 的 `inlineOptions` 模式，让结果在模态框内参与布局，避免裁剪和额外滚动。点击其他输入框、Tab 离开或点击外部会收起候选；搜索词仍保留，重新聚焦可继续选择。鼠标或触摸操作会在点击完成后收起，避免列表折叠使保存按钮移位而丢失点击；其他使用方保留原有下拉布局。

ASN 与用户搜索的候选区域使用固定高度，分页栏在加载期间保留，翻页时不因结果数量或加载状态改变布局，避免弹窗和分页按钮跳动。

ASN 搜索与连续选择界面截图：[桌面](screenshots/asn-picker-desktop.png)、[手机](screenshots/asn-picker-mobile.png)。截图使用模拟接口数据验证布局与交互；真实 MMDB 查询、缓存与刷新另由后端 HTTP 检查验证。

## 通用选择组件

`src/components/GroupSelect.vue` 接受 `kind`、`modelValue`（组 ID 数组）、`multiple`（默认 `true`）和 `disabled`，提供搜索、分页、删除已选项及合并预览，每次最多选择 50 个同类型组。

```vue
<GroupSelect ref="groupSelect" v-model="groupIds" kind="ip" @resolved="onResolved" />
```

使用内容前调用 `await groupSelect.resolveSelection()`，由后端重新校验全部组的归属、类型和当前内容。返回 `null` 表示空选择、失败或请求已被更新的选择取代，应停止依赖该内容的操作。选择变化时，`resolved` 事件立即发出 `null`，不能继续使用旧预览。

用户组所有用户模式返回 `user_mode: 'all'` 和空 `user_ids`，表示匹配规则；指定用户模式的空 `user_ids` 表示没有有效成员，二者不可混同。合并成功不代表拥有扫描、通知或授权权限。

本次仅交付组配置和通用选择能力，未改变扫描创建、搜索、通知或授权页面。内容规则、接口和迁移见[服务端组配置说明](https://github.com/wshijiang/network-mapping/blob/main/docs/CONFIG_GROUPS.md)。

验证命令：`pnpm test:groups`、`pnpm test:i18n`、`pnpm test:ui`、`pnpm test:theme`、`pnpm build`。界面截图使用模拟账号、组和用户数据；后端另有隔离数据库与 HTTP/CSRF 集成测试。

![组配置桌面界面（模拟数据）](screenshots/config-groups-desktop.png)

![组配置手机界面（模拟数据）](screenshots/config-groups-mobile.png)

## 登录 IP 白名单

用户安全页的 `IpGroupInput.vue` 复用 `TagSearchInput`，在同一输入框添加单个 IP、CIDR 或按名称选择 IP 组；支持 IPv4/IPv6 混合、逗号/空白/换行批量添加、规范化及去重，保存前会提交尚未添加的有效地址，未选择的名称会阻止保存。可一键添加当前 IP。组接口不可用时仍可手工输入，白名单本身加载失败时禁止覆盖保存。

组按 ID 引用保存，不复制地址；后续组内容修改会影响新的密码登录及 TOTP 验证。失效组显示在标签中，可移除后重新保存；全部地址和组都移除才会关闭限制。直接地址最多 64 条，组最多 50 个，服务端合并前最多 10000 条，最终以服务端校验为准。候选按当前账号过滤；连续选择保留搜索及页码，移焦收起，翻页保持固定高度。

管理员用户管理页复用同一组件添加地址、查看和移除已有组引用，便于恢复错误配置；新组由账号本人选择。旧服务端没有声明 `maximumGroups` 和返回 `groupIds` 时，只开放直接地址输入，避免引用字段被旧版静默忽略。升级顺序及接口见[服务端规则](https://github.com/wshijiang/network-mapping/blob/main/docs/CONFIG_GROUPS.md#登录-ip-白名单引用)。

界面截图：[桌面](screenshots/login-ip-allowlist-desktop.png)、[手机](screenshots/login-ip-allowlist-mobile.png)。截图与浏览器交互使用模拟接口数据；动态登录规则、越权拒绝、管理员恢复和事务回滚另以真实 PostgreSQL 隔离 schema 验证。
