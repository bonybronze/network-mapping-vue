<script setup>
import { tr } from '../i18n/index.js'
import { formatDateTime } from '../i18n/time.js'
import { assetUrlForDomain, assetUrlForIp } from '../utils/assetTarget.js'

defineProps({
  items: {
    type: Array,
    default: () => [],
  },
  canReadWeb: {
    type: Boolean,
    default: true,
  },
  canReadService: {
    type: Boolean,
    default: true,
  },
})

function endpointUrl(item) {
  const scheme = item.scheme || 'https'
  const port = item.port
  const isDefault = port == null || (scheme === 'http' && port === 80) || (scheme === 'https' && port === 443)
  return isDefault ? `${scheme}://${item.domain}` : `${scheme}://${item.domain}:${port}`
}

function formatTime(value) {
  if (!value) return '-'
  return formatDateTime(new Date(value))
}

function statusClass(code) {
  if (!code) return 'badge-ghost'
  if (code >= 200 && code < 300) return 'badge-success'
  if (code >= 300 && code < 400) return 'badge-info'
  if (code >= 400 && code < 500) return 'badge-warning'
  return 'badge-error'
}

function techList(item) {
  const list = item?.web?.technologies
  if (!Array.isArray(list)) return []
  return list.slice(0, 6)
}
</script>

<template>
  <div class="overflow-x-auto">
    <table class="table table-sm w-full">
      <thead>
        <tr>
          <th>{{ tr('域名端点') }}</th>
          <th>{{ tr('状态与标题') }}</th>
          <th>{{ tr('关联 IP / CDN') }}</th>
          <th>{{ tr('TLS 证书') }}</th>
          <th v-if="canReadWeb">{{ tr('技术栈 / 指纹') }}</th>
          <th>{{ tr('发现时间') }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="item in items" :key="item.endpoint_key" class="hover">
          <td class="align-top">
            <div class="flex items-start gap-2">
              <img
                v-if="item.icon_md5"
                :key="item.icon_md5"
                :src="`/api/assets/domain-favicon?icon_md5=${encodeURIComponent(item.icon_md5)}`"
                alt=""
                class="mt-0.5 size-4 shrink-0 rounded-xs object-contain"
                loading="lazy"
                @error="$event.target.style.display = 'none'"
              />
              <div class="min-w-0">
                <a
                  :href="assetUrlForDomain(item.domain)"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="link link-hover block break-all font-mono text-sm font-medium"
                >{{ endpointUrl(item) }}</a>
                <div class="mt-0.5 flex flex-wrap gap-1 text-xs opacity-70">
                  <span class="badge badge-outline badge-xs">{{ item.scheme }}</span>
                  <span v-if="item.sni && item.sni !== item.domain" class="font-mono">SNI: {{ item.sni }}</span>
                </div>
              </div>
            </div>
          </td>
          <td class="align-top max-w-xs">
            <div class="flex flex-wrap items-center gap-1.5">
              <span v-if="item.http_status_code" class="badge badge-xs font-mono" :class="statusClass(item.http_status_code)">
                {{ item.http_status_code }}
              </span>
              <span class="text-sm font-medium break-words">{{ item.title || (canReadService ? item.banner : '') || '-' }}</span>
            </div>
            <div v-if="item.final_url" class="mt-0.5 truncate font-mono text-xs opacity-60" :title="item.final_url">
              {{ item.final_url }}
            </div>
          </td>
          <td class="align-top">
            <a
              v-if="item.ip"
              :href="assetUrlForIp(item.ip)"
              target="_blank"
              rel="noopener noreferrer"
              class="link link-hover font-mono text-xs"
            >{{ item.ip }}</a>
            <span v-else class="font-mono text-xs opacity-50">-</span>
            <div v-if="item.resolved_ips?.length > 1" class="mt-0.5 text-xs opacity-60">
              {{ tr('共 {0} 个解析 IP', [item.resolved_ips.length]) }}
            </div>
            <div class="mt-1 flex flex-wrap gap-1">
              <span v-if="item.cdn_flag" class="badge badge-warning badge-xs">
                CDN{{ item.cdn?.provider ? `: ${item.cdn.provider}` : '' }}
              </span>
              <span v-if="item.cname_chain?.length" class="badge badge-ghost badge-xs font-mono" :title="item.cname_chain.join(' → ')">
                CNAME
              </span>
            </div>
          </td>
          <td class="align-top max-w-xs text-xs">
            <template v-if="item.tls_subject || item.tls_issuer">
              <div class="truncate font-mono" :title="item.tls_subject">{{ item.tls_subject || '-' }}</div>
              <div class="truncate opacity-60" :title="item.tls_issuer">{{ item.tls_issuer || '' }}</div>
              <div class="mt-1 flex flex-wrap gap-1">
                <span v-if="item.tls_hostname_match === true" class="badge badge-success badge-xs">{{ tr('域名匹配') }}</span>
                <span v-else-if="item.tls_hostname_match === false" class="badge badge-warning badge-xs">{{ tr('证书不匹配') }}</span>
                <span v-if="item.tls_self_signed" class="badge badge-ghost badge-xs">{{ tr('自签名') }}</span>
              </div>
            </template>
            <span v-else class="opacity-50">-</span>
          </td>
          <td v-if="canReadWeb" class="align-top text-xs">
            <div class="flex flex-wrap gap-1">
              <span v-for="tech in techList(item)" :key="tech.id" class="badge badge-primary badge-soft badge-xs">
                {{ tech.name || tech.id }}<template v-if="tech.version"> {{ tech.version }}</template>
              </span>
            </div>
            <div class="mt-1 space-y-0.5 font-mono opacity-65">
              <div v-if="item.icon_md5">icon: {{ item.icon_md5.slice(0, 12) }}…</div>
              <div v-if="item.js_md5?.length">js: {{ item.js_md5.length }}</div>
            </div>
          </td>
          <td class="align-top whitespace-nowrap text-xs opacity-75">
            <div>{{ tr('最近') }}: {{ formatTime(item.last_seen) }}</div>
            <div class="opacity-65">{{ tr('首次') }}: {{ formatTime(item.first_seen) }}</div>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
