<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Cable, Check, ChevronDown, CircleX, Copy, FileCheck, RotateCcwClock, RotateCw, SquarePen } from '@lucide/vue'
import { tr, uiText } from '@/i18n'
import { formatDateTime } from '@/i18n/time'
import AccessVerification from '@/components/AccessVerification.vue'
import AppAlert from '@/components/AppAlert.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import HelpTooltip from '@/components/HelpTooltip.vue'
import IpGroupInput from '@/components/IpGroupInput.vue'
import { useUnsavedChanges } from '@/composables/useUnsavedChanges'
import { withAccountVerification } from '@/utils/accountVerification.js'
import http from '@/utils/http'
import { ipValues } from '@/utils/ipEntries'
import { userRoles, rolePermissions } from '@/utils/userAccess.js'

const endpoint = '/api/config/sso'
const verification = ref(null)
const confirmDialog = ref(null)
const inviteForm = ref(null)
const draftForm = ref(null)
const secretForm = ref(null)
const status = ref(null)
const document = ref(null)
const reason = ref('')
const secret = ref('')
const secretReason = ref('')
const revisions = ref(null)
const transitionReason = ref('')
const rollbackRevision = ref('')
const action = ref('')
const conflict = ref(false)
const alert = ref(null)
const invitedEmail = ref('')
const registrationLink = ref('')
const pilotBound = ref(null)
const editing = ref(false)
const advancedOpen = ref(false)
const scim = ref(null)
const scimForm = ref(null)
const scimAllowlistPicker = ref(null)
const scimAllowlistPending = ref(false)
const scimEditing = ref(false)
const scimDraft = ref({ enabled: false, allow_profile_sync: true, allow_access_sync: true, ip_allowlist_text: '', ip_group_ids: [], role_mappings: [], change_reason: '' })
const maxRoleMappings = computed(() => scim.value?.max_role_mappings || 64)
const defaultRolePermissions = {
  2: ['read_results', 'create_scan', 'cancel_scan', 'retry_scan', 'export_results'],
  3: ['read_results', 'export_results'],
  4: ['read_audit', 'export_audit'],
}

function cloneRoleMappings(mappings) {
  return (mappings || []).map(rule => ({
    external_value: rule.external_value || '',
    role: rule.role,
    permissions: [...(rule.permissions || [])],
  }))
}

function roleLabel(role) {
  const item = userRoles.find(entry => entry.id === role)
  return tr(item ? item.label : String(role))
}

function permissionLabel(role, id) {
  const item = rolePermissions(role).find(entry => entry.id === id)
  return tr(item ? item.label : id)
}

function addRoleMapping() {
  if (scimDraft.value.role_mappings.length >= maxRoleMappings.value) return
  scimDraft.value.role_mappings.push({
    external_value: '',
    role: 3,
    permissions: [...defaultRolePermissions[3]],
  })
}

function removeRoleMapping(index) {
  scimDraft.value.role_mappings.splice(index, 1)
}

function onRoleMappingRoleChange(rule) {
  rule.permissions = [...(defaultRolePermissions[rule.role] || [])]
}
const generatedScimToken = ref('')
const copiedKey = ref('')
let copyTimer = null
let scimSaved = ''
const scimDirty = computed(() => scim.value !== null && scimEditing.value && (scimAllowlistPending.value || JSON.stringify(scimDraft.value) !== scimSaved))
const scimBaseUrl = computed(() => {
  const endpointPath = scim.value?.endpoint_path || '/api/scim/v2'
  try {
    if (document.value?.redirect_uri) {
      return `${new URL(document.value.redirect_uri).origin}${endpointPath}`
    }
  } catch {
    // Fall back to current origin when redirect_uri is not yet valid.
  }
  return `${window.location.origin}${endpointPath}`
})
const registrationModes = [
  { value: 'invitation', label: '邀请注册' },
  { value: 'automatic', label: '自动注册' },
]
const fields = [
  { key: 'display_name', label: '登录入口名称', limit: 100, type: 'text' },
  { key: 'issuer', label: 'OIDC Issuer', help: '身份提供方公布的签发者地址。请按原值填写。', limit: 2048, type: 'url', mono: true, copyable: true },
  { key: 'client_id', label: '客户端 ID', limit: 256, type: 'text', mono: true, copyable: true },
  { key: 'redirect_uri', label: '回调地址', help: '在身份提供方登记此 HTTPS 地址，路径为 /api/auth/oidc/callback。', limit: 2048, type: 'url', mono: true, copyable: true },
  { key: 'web_origin', label: '前端 HTTPS 来源', help: '浏览器完成登录后返回的前端来源，仅包含协议、主机和可选端口。', limit: 512, type: 'url', mono: true },
]
const advancedFields = [
  { key: 'username_claim', label: '用户名字段名', help: '填写 ID Token 顶层的用户名声明名称，默认 preferred_username。', limit: 256, type: 'text', mono: true },
  { key: 'email_claim', label: '邮箱字段名', help: '填写 ID Token 顶层的邮箱声明名称，默认 email。注册或绑定账户时必须提供且通过 email_verified 验证，其他登录场景可选。', limit: 256, type: 'text', mono: true },
]

let saved = ''
const draftDirty = computed(() => document.value !== null && (JSON.stringify(document.value) !== saved || !!reason.value))
const secretDirty = computed(() => !!secret.value || !!secretReason.value)
const dirty = computed(() => draftDirty.value || secretDirty.value || scimDirty.value)

function applyScim(data, { preserveDraft = false } = {}) {
  const savedDraft = {
    enabled: Boolean(data.enabled),
    allow_profile_sync: data.allow_profile_sync !== false,
    allow_access_sync: data.allow_access_sync !== false,
    ip_allowlist_text: (data.ip_allowlist || []).join('\n'),
    ip_group_ids: [...(data.ip_group_ids || [])],
    role_mappings: cloneRoleMappings(data.role_mappings),
    change_reason: '',
  }
  scim.value = data
  if (preserveDraft && scimEditing.value) {
    const previous = JSON.parse(scimSaved)
    for (const key of Object.keys(savedDraft)) {
      if (JSON.stringify(scimDraft.value[key]) === JSON.stringify(previous[key])) {
        scimDraft.value[key] = savedDraft[key]
      }
    }
    if (!data.has_token) scimDraft.value.enabled = false
    scimSaved = JSON.stringify(savedDraft)
    return
  }
  scimSaved = JSON.stringify(savedDraft)
  scimDraft.value = savedDraft
  scimAllowlistPending.value = false
  scimAllowlistPicker.value?.resetSearch()
  scimEditing.value = false
}

function toggleScimEdit() {
  if (action.value || draftDirty.value || secretDirty.value) return
  if (scimEditing.value) {
    if (scimSaved) scimDraft.value = JSON.parse(scimSaved)
    scimAllowlistPending.value = false
    scimAllowlistPicker.value?.resetSearch()
    scimEditing.value = false
    return
  }
  scimEditing.value = true
}

function apply(data) {
  status.value = data
  document.value = {
    username_claim: 'preferred_username',
    email_claim: 'email',
    ...(data.draft.document ?? {
      display_name: '',
      issuer: '',
      client_id: '',
      client_authentication: 'client_secret_basic',
      redirect_uri: '',
      web_origin: '',
      session_ttl_seconds: 28800,
      registration_mode: 'invitation',
    }),
  }
  saved = JSON.stringify(document.value)
  conflict.value = false
  reason.value = ''
  secret.value = ''
  secretReason.value = ''
  revisions.value = null
  registrationLink.value = ''
  pilotBound.value = null
  editing.value = false
  if (data.draft.document && data.draft.secret_version) void loadPilotStatus(data.revision)
}

function toggleEdit() {
  if (action.value || secretDirty.value || scimDirty.value) return
  if (editing.value) {
    if (saved) document.value = JSON.parse(saved)
    reason.value = ''
    editing.value = false
    return
  }
  editing.value = true
}

function registrationModeLabel(value) {
  const mode = registrationModes.find(item => item.value === value)
  return tr(mode ? mode.label : value)
}

async function loadPilotStatus(revision) {
  try {
    const { data } = await http.get(endpoint + '/pilot', { params: { revision } })
    if (status.value?.revision === revision) pilotBound.value = data.data.bound
  } catch (error) {
    if (status.value?.revision === revision) failure(error, '企业身份状态加载失败')
  }
}

function failure(error, title) {
  alert.value = {
    type: 'error',
    title: tr(title),
    description: uiText(error.response?.data?.message || '请检查网络连接后重试。'),
  }
}

async function load() {
  if (action.value) return
  if (dirty.value && !await confirmDialog.value.ask({
    message: tr('重新加载会放弃未保存的修改，是否继续？'),
    confirmText: tr('放弃修改'),
  })) return
  action.value = 'load'
  alert.value = null
  try {
    const [ssoResponse, scimResponse] = await Promise.all([
      http.get(endpoint, { timeout: 10000 }),
      http.get(endpoint + '/scim', { timeout: 10000 }),
    ])
    apply(ssoResponse.data.data)
    applyScim(scimResponse.data.data)
    generatedScimToken.value = ''
  } catch (error) {
    failure(error, '配置读取失败')
  } finally {
    action.value = ''
  }
}

async function save(credential = false) {
  const form = credential ? secretForm.value : draftForm.value
  if (action.value || conflict.value || scimDirty.value || (credential ? draftDirty.value : secretDirty.value) || !form?.reportValidity()) return false
  action.value = 'save'
  alert.value = null
  const payload = {
    expected_revision: status.value.revision,
    change_reason: (credential ? secretReason.value : reason.value).trim(),
    ...(credential ? { secret: secret.value } : { document: document.value }),
  }
  const url = credential ? endpoint + '/secret' : endpoint
  const submit = () => http.put(url, payload, { timeout: 10000 })
  try {
    let response
    try {
      response = await submit()
    } catch (error) {
      if (error.response?.data?.code !== 'step_up_required') throw error
      if (!await verification.value.verify('sso_configuration')) return false
      response = await submit()
    }
    apply(response.data.data)
    alert.value = { type: 'success', title: tr(credential ? '客户端密钥已保存' : 'SSO 配置已保存') }
    return true
  } catch (error) {
    conflict.value = error.response?.status === 409
    failure(error, '配置保存失败')
    return false
  } finally {
    action.value = ''
  }
}

async function validate(probe = false) {
  if (action.value) return
  action.value = 'validate'
  alert.value = null
  try {
    await http.post(endpoint + '/validate', { revision: status.value.revision, probe }, { timeout: 15000 })
    alert.value = { type: 'success', title: tr(probe ? '身份提供方连接校验通过' : '草稿和密钥已通过本地校验') }
  } catch (error) {
    failure(error, '本地校验失败')
  } finally {
    action.value = ''
  }
}

async function startPilot(operation, revision = status.value.revision) {
  if (action.value || dirty.value) return
  action.value = operation
  alert.value = null
  try {
    const response = await withAccountVerification(
      () => http.post(endpoint + '/pilot', { revision, action: operation }),
      purpose => verification.value.verify(purpose), 'sso_configuration',
    )
    if (response) window.location.assign(response.data.data.url)
  } catch (error) {
    failure(error, operation === 'bind' ? '绑定试点身份失败' : '创建试登失败')
  } finally {
    action.value = ''
  }
}

async function createRegistrationInvitation(sendEmail = false) {
  if (action.value || !status.value?.active_revision || !inviteForm.value?.reportValidity()) return
  action.value = sendEmail ? 'invite-email' : 'invite'
  registrationLink.value = ''
  alert.value = null
  try {
    const response = await withAccountVerification(
      () => http.post(endpoint + '/registration-invitations', {
        email: invitedEmail.value,
        active_revision: status.value.active_revision,
        send_email: sendEmail,
      }),
      purpose => verification.value.verify(purpose), 'sso_configuration',
    )
    if (response) {
      registrationLink.value = response.data.data.link
      if (response.data.data.email_sent) {
        alert.value = {
          type: 'success',
          title: tr('注册邀请邮件已发送'),
          description: tr('邀请链接有效期为 15 分钟，只能使用一次。'),
        }
      }
    }
  } catch (error) {
    failure(error, sendEmail ? '发送注册邀请邮件失败' : '创建注册邀请失败')
  } finally {
    action.value = ''
  }
}

async function transition(operation, label) {
  const changeReason = transitionReason.value.trim()
  if (action.value) return
  if (!await confirmDialog.value.ask({ message: tr(label), confirmText: tr('确认') })) return
  action.value = operation
  try {
    const response = await withAccountVerification(
      () => http.post(endpoint + '/' + operation, {
        expected_revision: status.value.revision,
        revision: operation === 'rollback' ? rollbackRevision.value : status.value.revision,
        change_reason: changeReason,
      }),
      purpose => verification.value.verify(purpose), 'sso_configuration',
    )
    if (response) {
      apply(response.data.data)
      transitionReason.value = ''
      rollbackRevision.value = ''
      alert.value = { type: 'success', title: tr('SSO 状态已更新') }
    }
  } catch (error) {
    failure(error, '配置保存失败')
  } finally {
    action.value = ''
  }
}

async function toggleHistory() {
  if (action.value) return
  if (revisions.value) {
    revisions.value = null
    return
  }
  action.value = 'history'
  try {
    revisions.value = (await http.get(endpoint + '/revisions', { timeout: 10000 })).data.data.revisions
  } catch (error) {
    failure(error, '配置读取失败')
  } finally {
    action.value = ''
  }
}

async function saveScim() {
  if (action.value || draftDirty.value || secretDirty.value || !scimForm.value?.reportValidity() || !scimAllowlistPicker.value?.commitPending()) return false
  action.value = 'scim-save'
  alert.value = null
  const payload = {
    enabled: Boolean(scimDraft.value.enabled),
    allow_profile_sync: Boolean(scimDraft.value.allow_profile_sync),
    allow_access_sync: Boolean(scimDraft.value.allow_access_sync),
    ip_allowlist: ipValues(scimDraft.value.ip_allowlist_text),
    ip_group_ids: scimDraft.value.ip_group_ids,
    role_mappings: scimDraft.value.role_mappings.map(rule => ({
      external_value: rule.external_value.trim(),
      role: rule.role,
      permissions: [...rule.permissions],
    })),
    change_reason: scimDraft.value.change_reason.trim(),
  }
  try {
    const response = await withAccountVerification(
      () => http.put(endpoint + '/scim', payload, { timeout: 10000 }),
      purpose => verification.value.verify(purpose), 'sso_configuration',
    )
    if (!response) return false
    applyScim(response.data.data)
    alert.value = { type: 'success', title: tr('SCIM v2 配置已保存') }
    return true
  } catch (error) {
    failure(error, 'SCIM v2 配置保存失败')
    return false
  } finally {
    action.value = ''
  }
}

async function rotateScimToken() {
  if (action.value) return
  action.value = 'scim-token'
  try {
    if (scim.value?.has_token && !await confirmDialog.value.ask({
      message: tr('重新生成后旧令牌会立即失效，是否继续？'),
      confirmText: tr('重新生成'),
    })) return
    alert.value = null
    const response = await withAccountVerification(
      () => http.post(endpoint + '/scim/token', { change_reason: scimDraft.value.change_reason.trim() }, { timeout: 10000 }),
      purpose => verification.value.verify(purpose), 'sso_configuration',
    )
    if (!response) return
    generatedScimToken.value = response.data.data.token
    applyScim(response.data.data.scim, { preserveDraft: true })
    alert.value = {
      type: 'success',
      title: tr('SCIM 访问令牌已生成'),
      description: tr('令牌仅展示一次，请立即复制到身份提供方。'),
    }
  } catch (error) {
    failure(error, 'SCIM 访问令牌生成失败')
  } finally {
    action.value = ''
  }
}

async function revokeScimToken() {
  if (action.value || !scim.value?.has_token) return
  action.value = 'scim-revoke'
  try {
    if (!await confirmDialog.value.ask({
      message: tr('吊销令牌会立即关闭 SCIM v2 并拒绝后续同步请求，是否继续？'),
      confirmText: tr('确认吊销'),
    })) return
    alert.value = null
    const response = await withAccountVerification(
      () => http.delete(endpoint + '/scim/token', { timeout: 10000 }),
      purpose => verification.value.verify(purpose), 'sso_configuration',
    )
    if (!response) return
    generatedScimToken.value = ''
    applyScim(response.data.data, { preserveDraft: true })
    alert.value = { type: 'success', title: tr('SCIM 访问令牌已吊销') }
  } catch (error) {
    failure(error, 'SCIM 访问令牌吊销失败')
  } finally {
    action.value = ''
  }
}

async function copyValue(value, key) {
  if (!value) return
  let copied = false
  try {
    await navigator.clipboard.writeText(value)
    copied = true
  } catch {
    const textarea = window.document.createElement('textarea')
    textarea.value = value
    textarea.setAttribute('readonly', '')
    textarea.style.position = 'fixed'
    textarea.style.opacity = '0'
    window.document.body.appendChild(textarea)
    textarea.select()
    try {
      copied = window.document.execCommand('copy')
    } catch {
      copied = false
    } finally {
      textarea.remove()
    }
  }
  if (!copied) {
    alert.value = { type: 'error', title: tr('浏览器不允许复制，请手动选择文本。') }
    return
  }
  copiedKey.value = key
  if (copyTimer) clearTimeout(copyTimer)
  copyTimer = setTimeout(() => {
    if (copiedKey.value === key) copiedKey.value = ''
  }, 1600)
}

useUnsavedChanges(dirty, () => {
  if (scimDirty.value) return saveScim()
  return save(secretDirty.value)
}, confirmDialog)
onMounted(async () => {
  await load()
  const outcome = new URLSearchParams(window.location.search).get('oidc')
  if (outcome === 'trial_passed') {
    alert.value = { type: 'success', title: tr('企业登录试登成功') }
  } else if (outcome === 'pilot_bound') {
    alert.value = { type: 'success', title: tr('试点身份已绑定，可以试登') }
  } else if (outcome === 'local_failed') {
    alert.value = { type: 'error', title: tr('企业单点登录失败'), description: tr('试登时请选择已绑定的企业身份并确认身份提供方返回用户名；首次绑定还需返回已验证邮箱。') }
  }
})
onBeforeUnmount(() => {
  if (copyTimer) clearTimeout(copyTimer)
})
</script>

<template>
  <div class="page-shell space-y-5">
    <ConfirmDialog ref="confirmDialog" />
    <AccessVerification ref="verification" />
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 class="page-title">{{ tr('单点登录') }}</h1>
        <p class="mt-1 text-sm opacity-65">{{ tr('管理 OIDC 身份提供方配置、试点试登验证、版本回滚及新用户注册邀请') }}</p>
      </div>
      <button type="button" class="btn btn-ghost btn-sm" :disabled="!!action" @click="load">
        <RotateCw :size="15" aria-hidden="true" />
        {{ tr('重新加载') }}
      </button>
    </div>

    <AppAlert v-if="alert" :type="alert.type" :title="alert.title" :description="alert.description" @close="alert = null" />
    <p v-if="action === 'load'" role="status"><span class="loading loading-spinner loading-sm" /> {{ tr('正在加载…') }}</p>

    <template v-if="status">
      <div class="card gap-4 border border-base-300 bg-base-100 p-5">
        <div class="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <dl class="grid flex-1 grid-cols-1 gap-4 sm:grid-cols-3 sm:divide-x sm:divide-base-300">
            <div class="sm:pr-5">
              <dt class="text-xs opacity-60">{{ tr('SSO 状态') }}</dt>
              <dd class="mt-1 font-semibold tabular-nums" :class="status.active_revision != null ? 'text-2xl' : 'text-base opacity-70'">{{ status.active_revision ?? tr('未启用') }}</dd>
            </div>
            <div class="sm:px-5">
              <dt class="text-xs opacity-60">{{ tr('草稿修订') }}</dt>
              <dd class="mt-1 text-2xl font-semibold tabular-nums">{{ status.revision }}</dd>
            </div>
            <div class="sm:pl-5">
              <dt class="text-xs opacity-60">{{ tr('客户端密钥版本') }}</dt>
              <dd class="mt-1 font-semibold tabular-nums" :class="status.draft.secret_version != null ? 'text-2xl' : 'text-base opacity-70'">{{ status.draft.secret_version ?? tr('未配置') }}</dd>
            </div>
          </dl>
          <div class="flex flex-wrap items-center gap-2 lg:shrink-0">
            <button type="button" class="btn btn-ghost btn-sm" :disabled="!!action || dirty || !status.draft.secret_version" @click="validate()">
              <FileCheck :size="15" aria-hidden="true" />
              {{ tr('本地校验') }}
            </button>
            <button type="button" class="btn btn-ghost btn-sm" :disabled="!!action || dirty || !status.draft.secret_version" @click="validate(true)">
              <Cable :size="15" aria-hidden="true" />
              {{ tr('连接校验') }}
            </button>
            <button type="button" class="btn btn-ghost btn-sm" :disabled="!!action" :aria-expanded="!!revisions" @click="toggleHistory">
              <RotateCcwClock :size="15" aria-hidden="true" />
              {{ tr('修订历史') }}
            </button>
          </div>
        </div>
        <div v-if="revisions" class="overflow-x-auto border-t border-base-300 pt-4">
          <table class="table table-sm table-fixed sm:table-auto">
            <caption class="sr-only">{{ tr('修订历史') }}</caption>
            <thead>
              <tr class="break-words">
                <th class="w-[18%] sm:w-auto">{{ tr('修订') }}</th>
                <th>{{ tr('时间') }}</th>
                <th>{{ tr('变更原因') }}</th>
                <th>{{ tr('密钥版本') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="item in revisions" :key="item.revision">
                <td>{{ item.revision }}</td>
                <td class="break-words sm:whitespace-nowrap">{{ formatDateTime(item.changed_at) }}</td>
                <td class="max-w-80 break-all whitespace-normal">{{ item.revision === 1 ? tr('initial disabled SSO draft') : item.change_reason }}</td>
                <td>{{ item.draft.secret_version ?? '—' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="grid grid-cols-1 items-start gap-5 xl:grid-cols-3">
        <div class="min-w-0 space-y-5 xl:col-span-2">
          <form ref="draftForm" class="card gap-4 border border-base-300 bg-base-100 p-5" @submit.prevent="save()">
            <div class="flex flex-wrap items-center justify-between gap-3 border-b border-base-300 pb-4">
              <div class="flex flex-wrap items-center gap-2">
                <h2 class="text-lg font-semibold">{{ tr('SSO 配置') }}</h2>
                <span class="badge badge-ghost badge-sm font-medium">OIDC</span>
              </div>
              <button type="button" class="btn btn-ghost btn-sm" :disabled="!!action || secretDirty || scimDirty" @click="toggleEdit">
                <CircleX v-if="editing" :size="15" aria-hidden="true" />
                <SquarePen v-else :size="15" aria-hidden="true" />
                {{ tr(editing ? '取消编辑' : '编辑配置') }}
              </button>
            </div>
            <fieldset class="grid min-w-0 gap-4 sm:grid-cols-2" :disabled="!!action || secretDirty || scimDirty">
              <fieldset v-for="field in fields" :key="field.key" class="fieldset min-w-0">
                <legend class="fieldset-legend">
                  <HelpTooltip v-if="field.help" :content="tr(field.help)">
                    <label :for="'sso-' + field.key" class="cursor-help">{{ tr(field.label) }}</label>
                  </HelpTooltip>
                  <label v-else :for="'sso-' + field.key">{{ tr(field.label) }}</label>
                </legend>
                <input v-if="editing" :id="'sso-' + field.key" v-model.trim="document[field.key]" class="input input-bordered w-full" :type="field.type" :maxlength="field.limit" required />
                <div v-else :id="'sso-' + field.key" class="flex min-h-10 w-full items-center gap-2 rounded-field bg-base-200 px-3 text-sm" :class="field.copyable && document[field.key] ? 'py-1.5 pr-1.5' : 'py-2'">
                  <span class="min-w-0 flex-1 break-all" :class="[field.mono ? 'font-mono' : '', field.copyable && document[field.key] ? 'select-all' : '']">{{ document[field.key] || '—' }}</span>
                  <button
                    v-if="field.copyable && document[field.key]"
                    type="button"
                    class="btn btn-ghost btn-xs btn-square shrink-0"
                    :aria-label="tr(copiedKey === field.key ? '已复制' : '复制')"
                    :title="tr(copiedKey === field.key ? '已复制' : '复制')"
                    @click="copyValue(document[field.key], field.key)"
                  >
                    <Check v-if="copiedKey === field.key" :size="14" class="text-success" aria-hidden="true" />
                    <Copy v-else :size="14" aria-hidden="true" />
                  </button>
                </div>
              </fieldset>
              <fieldset class="fieldset min-w-0">
                <legend class="fieldset-legend">
                  <HelpTooltip :content="tr('请与身份提供方为此客户端配置的令牌端点认证方式保持一致。client_secret_basic 使用 HTTP Basic 认证请求头；client_secret_post 将客户端 ID 和密钥放在请求体中。')">
                    {{ tr('客户端认证方式') }}
                  </HelpTooltip>
                </legend>
                <div v-if="editing" class="flex min-h-10 flex-wrap items-center gap-4">
                  <label for="sso-client-authentication-basic" class="flex cursor-pointer items-center gap-2">
                    <input id="sso-client-authentication-basic" v-model="document.client_authentication" type="radio" name="sso-client-authentication" value="client_secret_basic" class="radio radio-sm" />
                    <span>client_secret_basic</span>
                  </label>
                  <label for="sso-client-authentication-post" class="flex cursor-pointer items-center gap-2">
                    <input id="sso-client-authentication-post" v-model="document.client_authentication" type="radio" name="sso-client-authentication" value="client_secret_post" class="radio radio-sm" />
                    <span>client_secret_post</span>
                  </label>
                </div>
                <div v-else id="sso-client-authentication" class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 font-mono text-sm">{{ document.client_authentication || '—' }}</div>
              </fieldset>
              <fieldset class="fieldset min-w-0">
                <legend class="fieldset-legend">
                  <label for="sso-session-ttl">{{ tr('会话时长上限（秒）') }}</label>
                </legend>
                <input v-if="editing" id="sso-session-ttl" v-model.number="document.session_ttl_seconds" class="input input-bordered w-full" type="number" min="60" max="28800" required />
                <div v-else id="sso-session-ttl" class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 font-mono text-sm tabular-nums">{{ document.session_ttl_seconds ?? '—' }}</div>
              </fieldset>
              <fieldset class="fieldset min-w-0">
                <legend class="fieldset-legend">{{ tr('SSO 注册模式') }}</legend>
                <div v-if="editing" class="flex min-h-10 flex-wrap items-center gap-4">
                  <label v-for="mode in registrationModes" :key="mode.value" :for="'sso-registration-mode-' + mode.value" class="flex cursor-pointer items-center gap-2">
                    <input :id="'sso-registration-mode-' + mode.value" v-model="document.registration_mode" type="radio" name="sso-registration-mode" :value="mode.value" class="radio radio-sm" />
                    <span>{{ tr(mode.label) }}</span>
                  </label>
                </div>
                <div v-else id="sso-registration-mode" class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 text-sm">{{ registrationModeLabel(document.registration_mode) }}</div>
              </fieldset>
              <div class="min-w-0 border-t border-dashed border-base-300 pt-4 sm:col-span-2">
                <button type="button" class="flex w-full cursor-pointer items-center justify-between rounded-field py-1 text-sm font-medium transition-opacity hover:opacity-80" :aria-expanded="advancedOpen" aria-controls="sso-advanced-settings" @click="advancedOpen = !advancedOpen">
                  <span>{{ tr('高级设置') }}</span>
                  <ChevronDown :size="16" class="opacity-70 transition-transform duration-200" :class="advancedOpen ? 'rotate-180' : ''" aria-hidden="true" />
                </button>
                <div id="sso-advanced-settings" class="grid transition-[grid-template-rows] duration-200 ease-out" :class="advancedOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'" :inert="advancedOpen ? undefined : ''" :aria-hidden="advancedOpen ? 'false' : 'true'">
                  <div class="min-h-0 overflow-hidden transition-opacity duration-200" :class="advancedOpen ? 'opacity-100' : 'opacity-0'">
                    <fieldset class="grid min-w-0 gap-4 pt-3 sm:grid-cols-2">
                      <fieldset v-for="field in advancedFields" :key="field.key" class="fieldset min-w-0">
                        <legend class="fieldset-legend">
                          <HelpTooltip v-if="field.help" :content="tr(field.help)">
                            <label :for="'sso-' + field.key" class="cursor-help">{{ tr(field.label) }}</label>
                          </HelpTooltip>
                          <label v-else :for="'sso-' + field.key">{{ tr(field.label) }}</label>
                        </legend>
                        <input v-if="editing" :id="'sso-' + field.key" v-model.trim="document[field.key]" class="input input-bordered w-full" :type="field.type" :maxlength="field.limit" required />
                        <div v-else :id="'sso-' + field.key" class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 text-sm break-all" :class="field.mono ? 'font-mono' : ''">{{ document[field.key] || '—' }}</div>
                      </fieldset>
                    </fieldset>
                  </div>
                </div>
              </div>
              <fieldset class="fieldset min-w-0 sm:col-span-2">
                <legend class="fieldset-legend">
                  <label for="sso-reason">{{ tr('变更原因') }}</label>
                  <span class="badge badge-ghost badge-sm">{{ tr('可选') }}</span>
                </legend>
                <input v-if="editing" id="sso-reason" v-model.trim="reason" class="input input-bordered w-full" maxlength="500" />
                <div v-else id="sso-reason" class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 text-sm break-all">{{ reason || '—' }}</div>
              </fieldset>
            </fieldset>
            <button v-if="editing" type="submit" class="btn btn-neutral btn-sm self-start" :disabled="!!action || conflict || secretDirty || scimDirty || !draftDirty">{{ tr('保存配置') }}</button>
          </form>

          <form v-if="status.draft.document" ref="secretForm" class="card gap-4 border border-base-300 bg-base-100 p-5" @submit.prevent="save(true)">
            <div class="flex flex-wrap items-center gap-2">
              <h2 class="text-lg font-semibold">{{ tr('客户端密钥') }}</h2>
              <span class="badge badge-ghost badge-sm font-medium">{{ status.draft.secret_version != null ? tr('版本 {0}', [status.draft.secret_version]) : tr('未配置') }}</span>
            </div>
            <fieldset class="grid min-w-0 gap-4 sm:grid-cols-2" :disabled="!!action || draftDirty || scimDirty">
              <fieldset class="fieldset min-w-0">
                <legend class="fieldset-legend">
                  <label for="sso-client-secret">{{ tr('新客户端密钥') }}</label>
                </legend>
                <input id="sso-client-secret" v-model="secret" class="input input-bordered w-full" type="password" autocomplete="new-password" maxlength="2048" :placeholder="tr('输入新的客户端密钥')" required />
              </fieldset>
              <fieldset class="fieldset min-w-0">
                <legend class="fieldset-legend">
                  <label for="sso-secret-reason">{{ tr('变更原因') }}</label>
                  <span class="badge badge-ghost badge-sm">{{ tr('可选') }}</span>
                </legend>
                <input id="sso-secret-reason" v-model.trim="secretReason" class="input input-bordered w-full" maxlength="500" :placeholder="tr('说明密钥轮换原因')" />
              </fieldset>
            </fieldset>
            <button type="submit" class="btn btn-neutral btn-sm self-start" :disabled="!!action || conflict || draftDirty || scimDirty || !secretDirty">{{ tr('保存密钥') }}</button>
          </form>

          <form v-if="scim" ref="scimForm" class="card gap-4 border border-base-300 bg-base-100 p-5" @submit.prevent="saveScim">
            <div class="flex flex-wrap items-center justify-between gap-3 border-b border-base-300 pb-4">
              <div class="flex flex-wrap items-center gap-2">
                <h2 class="text-lg font-semibold">{{ tr('SCIM v2 自动开通') }}</h2>
                <span class="badge badge-sm" :class="scim.enabled ? 'badge-soft badge-success' : 'badge-ghost'">{{ tr(scim.enabled ? '已启用' : '未启用') }}</span>
              </div>
              <button type="button" class="btn btn-ghost btn-sm" :disabled="!!action || draftDirty || secretDirty" @click="toggleScimEdit">
                <CircleX v-if="scimEditing" :size="15" aria-hidden="true" />
                <SquarePen v-else :size="15" aria-hidden="true" />
                {{ tr(scimEditing ? '取消编辑' : '编辑配置') }}
              </button>
            </div>
            <AppAlert v-if="scim.enabled && !status.active_revision" type="warning" :title="tr('当前 SSO 尚未启用')" :description="tr('启用 SSO 后 SCIM v2 接口才会开始生效。')" />
            <fieldset class="grid min-w-0 gap-4 sm:grid-cols-2" :disabled="!!action || draftDirty || secretDirty">
              <fieldset class="fieldset min-w-0 sm:col-span-2">
                <legend class="fieldset-legend">
                  <label for="scim-base-url">{{ tr('SCIM 基础地址') }}</label>
                </legend>
                <div id="scim-base-url" class="flex min-h-10 w-full items-center gap-2 rounded-field bg-base-200 py-1.5 pr-1.5 pl-3 text-sm">
                  <span class="min-w-0 flex-1 break-all font-mono select-all">{{ scimBaseUrl }}</span>
                  <button
                    type="button"
                    class="btn btn-ghost btn-xs btn-square shrink-0"
                    :aria-label="tr(copiedKey === 'scim_base_url' ? '已复制' : '复制')"
                    :title="tr(copiedKey === 'scim_base_url' ? '已复制' : '复制')"
                    @click="copyValue(scimBaseUrl, 'scim_base_url')"
                  >
                    <Check v-if="copiedKey === 'scim_base_url'" :size="14" class="text-success" aria-hidden="true" />
                    <Copy v-else :size="14" aria-hidden="true" />
                  </button>
                </div>
              </fieldset>
              <fieldset class="fieldset min-w-0">
                <legend class="fieldset-legend">{{ tr('协议开关') }}</legend>
                <label class="flex cursor-pointer items-center gap-3">
                  <input v-model="scimDraft.enabled" type="checkbox" class="toggle toggle-sm" :disabled="!scimEditing || (!scim.has_token && !scimDraft.enabled)" />
                  <span class="text-sm">{{ tr('启用 SCIM v2') }}</span>
                </label>
                <p class="text-xs opacity-65">{{ !scim.has_token ? tr('请先生成 SCIM 访问令牌') : tr('通过 SCIM 开通的账号归类为自动注册，默认角色为只读。') }}</p>
              </fieldset>
              <fieldset class="fieldset min-w-0">
                <legend class="fieldset-legend">{{ tr('资料同步') }}</legend>
                <label class="flex cursor-pointer items-center gap-3">
                  <input v-model="scimDraft.allow_profile_sync" type="checkbox" class="toggle toggle-sm" :disabled="!scimEditing" />
                  <span class="text-sm">{{ tr('自动更新用户资料') }}</span>
                </label>
                <p class="text-xs opacity-65">{{ tr('自动同步用户名和邮箱（包含管理员用户）；管理员的停用与删除请求仍会被忽略。') }}</p>
              </fieldset>
              <fieldset class="fieldset min-w-0 sm:col-span-2">
                <legend class="fieldset-legend">{{ tr('权限同步') }}</legend>
                <label class="flex cursor-pointer items-center gap-3">
                  <input v-model="scimDraft.allow_access_sync" type="checkbox" class="toggle toggle-sm" :disabled="!scimEditing" />
                  <span class="text-sm">{{ tr('自动调整用户权限') }}</span>
                </label>
                <p class="text-xs opacity-65">{{ tr('根据 SCIM 角色、权限声明或组映射自动调整普通、只读、审计用户的角色与权限；管理员用户不自动调整。') }}</p>
              </fieldset>
              <fieldset class="fieldset min-w-0 sm:col-span-2">
                <legend class="fieldset-legend">
                  <HelpTooltip :content="tr('按列表顺序匹配 SCIM 用户的 roles 与 Groups 名称（不区分大小写）。未命中时回退至内置角色名（user、read_only、auditor）。映射规则不允许授予管理员角色。')">
                    <span class="cursor-help">{{ tr('SCIM 角色与组映射') }}</span>
                  </HelpTooltip>
                </legend>
                <div v-if="scimEditing" class="space-y-3">
                  <div v-for="(rule, index) in scimDraft.role_mappings" :key="index" class="space-y-3 rounded-box border border-base-300 bg-base-200/40 p-3">
                    <div class="grid min-w-0 gap-3 sm:grid-cols-2">
                      <fieldset class="fieldset min-w-0">
                        <legend class="fieldset-legend">
                          <label :for="'scim-mapping-value-' + index">{{ tr('SCIM 角色 / 组名') }}</label>
                        </legend>
                        <input :id="'scim-mapping-value-' + index" v-model.trim="rule.external_value" class="input input-bordered input-sm w-full font-mono" maxlength="128" placeholder="SecOps-Scanners" required />
                      </fieldset>
                      <fieldset class="fieldset min-w-0">
                        <legend class="fieldset-legend">
                          <label :for="'scim-mapping-role-' + index">{{ tr('映射角色') }}</label>
                        </legend>
                        <div class="flex items-center gap-2">
                          <select :id="'scim-mapping-role-' + index" v-model.number="rule.role" class="select select-bordered select-sm w-full" @change="onRoleMappingRoleChange(rule)">
                            <option v-for="role in userRoles" :key="role.id" :value="role.id">{{ tr(role.label) }}</option>
                          </select>
                          <button type="button" class="btn btn-soft btn-error btn-sm shrink-0" @click="removeRoleMapping(index)">{{ tr('移除') }}</button>
                        </div>
                      </fieldset>
                    </div>
                    <div class="flex flex-wrap gap-x-4 gap-y-2">
                      <label v-for="perm in rolePermissions(rule.role)" :key="perm.id" class="flex cursor-pointer items-center gap-2 text-xs">
                        <input v-model="rule.permissions" :value="perm.id" type="checkbox" class="checkbox checkbox-xs" />
                        <span>{{ tr(perm.label) }}</span>
                      </label>
                    </div>
                  </div>
                  <button type="button" class="btn btn-ghost btn-sm" :disabled="scimDraft.role_mappings.length >= maxRoleMappings" @click="addRoleMapping">{{ tr('添加映射规则') }}</button>
                </div>
                <div v-else class="overflow-x-auto rounded-field bg-base-200 px-3 py-2 text-sm">
                  <table v-if="scim.role_mappings?.length" class="table table-sm">
                    <caption class="sr-only">{{ tr('SCIM 角色与组映射') }}</caption>
                    <thead>
                      <tr>
                        <th>{{ tr('SCIM 角色 / 组名') }}</th>
                        <th>{{ tr('映射角色') }}</th>
                        <th>{{ tr('权限') }}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr v-for="(rule, index) in scim.role_mappings" :key="index">
                        <td class="font-mono break-all">{{ rule.external_value }}</td>
                        <td class="whitespace-nowrap">{{ roleLabel(rule.role) }}</td>
                        <td>
                          <div class="flex flex-wrap gap-1">
                            <span v-for="perm in rule.permissions" :key="perm" class="badge badge-ghost badge-sm">{{ permissionLabel(rule.role, perm) }}</span>
                          </div>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                  <span v-else class="opacity-65">{{ tr('未配置自定义映射（仅使用内置角色名与权限声明）') }}</span>
                </div>
              </fieldset>
              <fieldset class="fieldset min-w-0 sm:col-span-2">
                <legend class="fieldset-legend">
                  <HelpTooltip :content="tr('可添加 IPv4、IPv6、CIDR 直接地址或复用的 IP 组。直接地址和 IP 组均为空时表示不限制来源，生产环境建议配置为身份提供方出口地址。')">
                    <label for="scim-ip-allowlist" class="cursor-help">{{ tr('SCIM 服务器白名单地址') }}</label>
                  </HelpTooltip>
                </legend>
                <IpGroupInput
                  v-if="scimEditing"
                  ref="scimAllowlistPicker"
                  v-model="scimDraft.ip_allowlist_text"
                  v-model:group-ids="scimDraft.ip_group_ids"
                  :groups="scim.ip_groups || []"
                  :maximum-entries="scim.max_ip_allowlist_entries || 64"
                  :maximum-groups="scim.max_ip_groups || 50"
                  :disabled="!!action || draftDirty || secretDirty"
                  @pending="scimAllowlistPending = $event"
                />
                <div v-else id="scim-ip-allowlist" class="flex min-h-10 w-full flex-wrap items-center gap-2 rounded-field bg-base-200 px-3 py-2 text-sm">
                  <template v-if="scim.ip_allowlist?.length || scim.ip_groups?.length">
                    <span v-for="entry in scim.ip_allowlist || []" :key="entry" class="badge badge-ghost h-auto max-w-full py-1 font-mono break-all">{{ entry }}</span>
                    <span v-for="group in scim.ip_groups || []" :key="group.id" class="badge badge-ghost h-auto max-w-full gap-1 py-1">
                      <span class="max-w-48 truncate" :title="group.name || group.id">{{ tr('IP 组') }}：{{ group.name || group.id }}</span>
                      <span v-if="group.available === false" class="text-error">{{ tr('引用失效') }}</span>
                    </span>
                  </template>
                  <span v-else class="opacity-65">{{ tr('未限制来源地址') }}</span>
                </div>
                <p v-if="scim.ip_allowlist_valid === false" role="alert" class="text-sm text-error">{{ tr('SCIM 白名单组配置无效，后续 SCIM 请求将被拒绝；请调整或移除失效的 IP 组后保存。') }}</p>
              </fieldset>
              <fieldset v-if="scimEditing" class="fieldset min-w-0 sm:col-span-2">
                <legend class="fieldset-legend">
                  <label for="scim-reason">{{ tr('变更原因') }}</label>
                  <span class="badge badge-ghost badge-sm">{{ tr('可选') }}</span>
                </legend>
                <input id="scim-reason" v-model.trim="scimDraft.change_reason" class="input input-bordered w-full" maxlength="500" />
              </fieldset>
            </fieldset>
            <button v-if="scimEditing" type="submit" class="btn btn-neutral btn-sm self-start" :disabled="!!action || draftDirty || secretDirty || !scimDirty">{{ tr('保存 SCIM 配置') }}</button>

            <div class="space-y-3 border-t border-base-300 pt-4">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="space-y-0.5">
                  <h3 class="text-sm font-semibold">{{ tr('SCIM 访问令牌') }}</h3>
                  <p class="text-xs opacity-65">
                    <template v-if="scim.has_token">
                      <span class="font-mono">{{ scim.token_prefix }}…</span>
                      <span v-if="scim.token_created_at"> · {{ tr('创建于 {0}', [formatDateTime(scim.token_created_at)]) }}</span>
                      <span v-if="scim.token_last_used_at"> · {{ tr('最近使用 {0}', [formatDateTime(scim.token_last_used_at)]) }}</span>
                    </template>
                    <template v-else>{{ tr('尚未生成访问令牌') }}</template>
                  </p>
                </div>
                <div class="flex flex-wrap gap-2">
                  <button type="button" class="btn btn-ghost btn-sm" :disabled="!!action" @click="rotateScimToken">{{ tr(scim.has_token ? '重新生成令牌' : '生成访问令牌') }}</button>
                  <button v-if="scim.has_token" type="button" class="btn btn-soft btn-error btn-sm" :disabled="!!action" @click="revokeScimToken">{{ tr('吊销令牌') }}</button>
                </div>
              </div>
              <fieldset v-if="generatedScimToken" class="fieldset min-w-0">
                <legend class="fieldset-legend">
                  <label for="scim-generated-token">{{ tr('令牌仅展示一次，请立即复制到身份提供方。') }}</label>
                </legend>
                <div id="scim-generated-token" class="flex min-h-10 w-full items-center gap-2 rounded-field bg-base-200 py-1.5 pr-1.5 pl-3 text-sm">
                  <span class="min-w-0 flex-1 break-all font-mono select-all">{{ generatedScimToken }}</span>
                  <button
                    type="button"
                    class="btn btn-ghost btn-xs btn-square shrink-0"
                    :aria-label="tr(copiedKey === 'scim_token' ? '已复制' : '复制')"
                    :title="tr(copiedKey === 'scim_token' ? '已复制' : '复制')"
                    @click="copyValue(generatedScimToken, 'scim_token')"
                  >
                    <Check v-if="copiedKey === 'scim_token'" :size="14" class="text-success" aria-hidden="true" />
                    <Copy v-else :size="14" aria-hidden="true" />
                  </button>
                </div>
              </fieldset>
            </div>
          </form>
        </div>

        <div class="min-w-0 space-y-5 xl:col-span-1">
          <div class="card gap-4 border border-base-300 bg-base-100 p-5">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h2 class="text-lg font-semibold">{{ tr('登录入口') }}</h2>
              <span v-if="status.trial_passed" class="badge badge-soft badge-success badge-sm gap-1.5">
                <span class="size-1.5 rounded-full bg-success" aria-hidden="true" />
                {{ tr('当前草稿已通过试登') }}
              </span>
              <span v-else-if="pilotBound === true" class="badge badge-soft badge-success badge-sm gap-1.5">
                <span class="size-1.5 rounded-full bg-success" aria-hidden="true" />
                {{ tr('试点身份已绑定') }}
              </span>
            </div>
            <p class="text-sm opacity-70">{{ tr('先校验身份提供方连接，再绑定试点账户。用已绑定的企业身份完成试登后即可启用。') }}</p>
            <div class="flex flex-wrap items-center gap-2">
              <button type="button" class="btn btn-ghost btn-sm" :disabled="!!action || dirty || pilotBound !== false" @click="startPilot('bind')">{{ tr('绑定试点身份') }}</button>
              <button type="button" class="btn btn-ghost btn-sm" :disabled="!!action || dirty || pilotBound !== true" @click="startPilot('trial')">{{ tr('发起试登') }}</button>
            </div>
            <div class="space-y-4 border-t border-base-300 pt-4">
              <fieldset class="grid min-w-0 gap-3" :disabled="!!action">
                <fieldset class="fieldset min-w-0">
                  <legend class="fieldset-legend">
                    <label for="sso-transition-reason">{{ tr('变更原因') }}</label>
                    <span class="badge badge-ghost badge-sm">{{ tr('可选') }}</span>
                  </legend>
                  <input id="sso-transition-reason" v-model.trim="transitionReason" class="input input-bordered w-full" maxlength="500" :placeholder="tr('填写启用、暂停或回滚说明')" />
                </fieldset>
                <fieldset v-if="status.active_revision" class="fieldset min-w-0">
                  <legend class="fieldset-legend">
                    <label for="sso-rollback-revision">{{ tr('回滚修订') }}</label>
                  </legend>
                  <input id="sso-rollback-revision" v-model.number="rollbackRevision" class="input input-bordered w-full" type="number" min="1" :placeholder="tr('输入目标修订号，如 {0}', [status.active_revision])" />
                </fieldset>
              </fieldset>
              <div class="flex flex-wrap gap-2">
                <button type="button" class="btn btn-neutral btn-sm" :disabled="!!action || dirty || !status.trial_passed" @click="transition('activate', '启用当前已通过试登的 SSO 草稿？')">{{ tr('启用 SSO') }}</button>
                <button v-if="status.active_revision && rollbackRevision" type="button" class="btn btn-outline btn-sm" :disabled="!!action || dirty" @click="startPilot('trial', rollbackRevision)">{{ tr('试登回滚修订') }}</button>
                <button v-if="status.active_revision" type="button" class="btn btn-outline btn-sm" :disabled="!!action || dirty || !rollbackRevision" @click="transition('rollback', '回滚到输入的 SSO 修订？')">{{ tr('回滚') }}</button>
                <button v-if="status.active_revision" type="button" class="btn btn-soft btn-error btn-sm" :disabled="!!action || dirty" @click="transition('disable', '暂停新的企业单点登录？')">{{ tr('暂停 SSO') }}</button>
              </div>
            </div>
          </div>

          <form v-if="status.active_revision" ref="inviteForm" class="card gap-4 border border-base-300 bg-base-100 p-5" @submit.prevent="createRegistrationInvitation()">
            <div class="space-y-1">
              <h2 class="text-lg font-semibold">{{ tr('邀请新用户注册') }}</h2>
              <p class="text-sm opacity-70">{{ tr('为新成员生成一次性注册邀请链接，或直接发送邀请邮件。') }}</p>
            </div>
            <fieldset class="fieldset min-w-0">
              <legend class="fieldset-legend">
                <label for="sso-invited-email">{{ tr('受邀邮箱') }}</label>
              </legend>
              <input id="sso-invited-email" v-model.trim="invitedEmail" class="input input-bordered w-full" type="email" maxlength="320" placeholder="name@company.com" required :disabled="!!action" />
            </fieldset>
            <div class="flex flex-wrap gap-2 self-start">
              <button type="submit" class="btn btn-neutral btn-sm" :disabled="!!action">{{ tr('生成注册邀请链接') }}</button>
              <button type="button" class="btn btn-ghost btn-sm" :disabled="!!action" @click="createRegistrationInvitation(true)">{{ tr('发送邀请邮件') }}</button>
            </div>
            <fieldset v-if="registrationLink" class="fieldset min-w-0">
              <legend class="fieldset-legend">
                <label for="sso-registration-link">{{ tr('邀请链接有效期为 15 分钟，只能使用一次。') }}</label>
              </legend>
              <input id="sso-registration-link" :value="registrationLink" class="input input-bordered w-full" readonly @focus="$event.target.select()" />
            </fieldset>
          </form>
        </div>
      </div>
    </template>
  </div>
</template>
