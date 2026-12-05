<script setup>
import { ref } from 'vue'
import { tr } from '../i18n/index.js'
import http from '@/utils/http'
import { withAccountVerification } from '@/utils/accountVerification.js'
import AccessVerification from './AccessVerification.vue'
import UserAccessFields from './UserAccessFields.vue'
import { accessForm, accessPolicy, rolePermissions, userRoles } from '@/utils/userAccess.js'

const emit = defineEmits(['saved'])
const dialog = ref(null)
const verification = ref(null)
const user = ref(null)
const form = ref(null)
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const scanners = ref([])
function message(failure) {
  return failure?.response?.data?.error?.message || failure?.response?.data?.message || tr('权限操作失败，请稍后重试。')
}

async function open(target) {
  user.value = target
  error.value = ''
  form.value = null
  loading.value = true
  dialog.value.showModal()
  try {
    const [access, nodes] = await Promise.all([
      http.get(`/api/admin/users/${target.id}/access`),
      http.get('/api/scanner/list'),
    ])
    if (user.value !== target || !dialog.value.open) return
    const { role, version, policy } = access.data.data
    scanners.value = nodes.data.data || []
    form.value = { ...accessForm(role, policy ?? {}), version, legacy: policy === null, reason: '' }
  } catch (failure) {
    if (user.value === target) error.value = message(failure)
  } finally {
    if (user.value === target) loading.value = false
  }
}

function roleChanged() {
  form.value.permissions = form.value.permissions.filter(id => rolePermissions(form.value.role).some(permission => permission.id === id))
}

async function save() {
  saving.value = true
  error.value = ''
  const current = form.value
  const body = {
    role: current.role,
    expected_version: current.version,
    reason: current.reason.trim(),
    policy: accessPolicy(current),
  }
  try {
    const url = `/api/admin/users/${user.value.id}/access`
    const response = await withAccountVerification(() => http.put(url, body), () => verification.value.verify())
    if (!response) return
    dialog.value.close()
    emit('saved')
  } catch (failure) {
    error.value = message(failure)
  } finally {
    saving.value = false
  }
}

defineExpose({ open })
</script>

<template>
  <dialog ref="dialog" class="modal" @cancel="saving && $event.preventDefault()" @close="user = null; form = null">
    <form class="modal-box w-[calc(100vw-2rem)] max-w-2xl" @submit.prevent="save">
      <h3 class="text-lg font-semibold">{{ tr('编辑权限') }} · {{ user?.username }}</h3>
      <p v-if="error" class="alert alert-error mt-4" role="alert">{{ error }}</p>
      <div v-if="loading" class="skeleton mt-4 h-32 w-full"></div>
      <template v-if="form">
        <p v-if="form.legacy" class="alert alert-warning mt-4">{{ tr('保存后，此账号将使用显式授权。原有应用凭据和未完成的扫描任务将失效。') }}</p>
        <fieldset class="fieldset mt-4">
          <legend class="fieldset-legend">{{ tr('角色') }}</legend>
          <select v-model.number="form.role" class="select select-bordered w-full" :aria-label="tr('角色')" @change="roleChanged">
            <option v-for="role in userRoles" :key="role.id" :value="role.id">{{ tr(role.label) }}</option>
          </select>
        </fieldset>
        <UserAccessFields v-model="form" :scanners="scanners" />
        <label class="fieldset"><span class="fieldset-legend">{{ tr('变更原因') }}</span><textarea v-model="form.reason" class="textarea textarea-bordered w-full" maxlength="500" required></textarea></label>
      </template>
      <div class="modal-action">
        <button type="button" class="btn" :disabled="saving" @click="dialog.close()">{{ tr('取消') }}</button>
        <button type="submit" class="btn btn-neutral" :disabled="!form || saving">{{ tr('保存权限') }}</button>
      </div>
    </form>
  </dialog>
  <AccessVerification ref="verification" />
</template>
