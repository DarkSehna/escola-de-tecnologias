// ==========================================================================
// CONTROLADOR DO PORTAL DO PROFESSOR (TITANTECH)
// Escola de Tecnologias - Laboratório de Tecnologias
// Sincronização em Tempo Real via Cloudflare Worker (KV)
// ==========================================================================

const config = window.TitanTechConfig || {
    WORKER_LOCKS_API_URL: 'https://portal-locks-api.gabrielsehna.workers.dev',
    STORAGE_KEY: 'titanTech_tool_visibility',
    DEFAULT_BLOCKED_TOOLS: [
        'assistente-games',
        'assistente-robotica',
        'assistente-treinamento',
        'telemetria-coaching',
        'seletor-prompts'
    ],
    getEffectiveVisibility: (id, state) => {
        if (state && typeof state[id] === 'boolean') return state[id];
        return !['assistente-games', 'assistente-robotica', 'assistente-treinamento', 'telemetria-coaching', 'seletor-prompts'].includes(id);
    }
};

const SESSION_TOKEN_KEY = 'titanTech_teacher_token';
const SESSION_NAME_KEY = 'titanTech_teacher_name';
const SESSION_ROLE_KEY = 'titanTech_teacher_role';

document.addEventListener('DOMContentLoaded', () => {
    initAdminPortal();
});

function initAdminPortal() {
    const loginSection = document.getElementById('login-section');
    const adminSection = document.getElementById('admin-section');

    const inputPin = document.getElementById('teacher-pin');
    const btnSubmit = document.getElementById('btn-submit-pin');
    const loginError = document.getElementById('login-error-msg');

    const adminBadge = document.getElementById('admin-badge-name');
    const panelGabriel = document.getElementById('panel-gabriel');
    const panelSandro = document.getElementById('panel-sandro');
    const btnLogout = document.getElementById('btn-logout');

    const syncDot = document.getElementById('sync-status-dot');
    const syncText = document.getElementById('sync-status-text');

    // Verifica se já existe uma sessão ativa válida nesta aba (sessionStorage)
    const activeToken = sessionStorage.getItem(SESSION_TOKEN_KEY);
    const activeTeacher = sessionStorage.getItem(SESSION_NAME_KEY);
    const activeRole = sessionStorage.getItem(SESSION_ROLE_KEY);

    if (activeToken) {
        showDashboard(activeTeacher || 'Professor', activeRole || 'gabriel');
        syncFromWorker();
    }

    // Escuta evento de submissão do PIN
    btnSubmit.addEventListener('click', handleLogin);
    inputPin.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') handleLogin();
    });

    // Logout: Remove estritamente da sessionStorage
    btnLogout.addEventListener('click', () => {
        sessionStorage.removeItem(SESSION_TOKEN_KEY);
        sessionStorage.removeItem(SESSION_NAME_KEY);
        sessionStorage.removeItem(SESSION_ROLE_KEY);
        adminSection.classList.add('hidden');
        loginSection.classList.remove('hidden');
        inputPin.value = '';
        inputPin.focus();
    });

    /**
     * Autenticação segura contra a API do Worker
     */
    async function handleLogin() {
        const pin = inputPin.value.trim();
        loginError.classList.add('hidden');

        if (!pin) {
            inputPin.focus();
            return;
        }

        btnSubmit.disabled = true;
        btnSubmit.textContent = 'Verificando...';

        try {
            const response = await fetch(`${config.WORKER_LOCKS_API_URL}/api/auth`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ pin })
            });

            const data = await response.json().catch(() => ({}));

            if (response.ok && data.success && data.token) {
                // Guarda exclusivamente em sessionStorage para segurança em máquinas compartilhadas
                sessionStorage.setItem(SESSION_TOKEN_KEY, data.token);
                sessionStorage.setItem(SESSION_NAME_KEY, data.teacher || 'Professor');
                sessionStorage.setItem(SESSION_ROLE_KEY, data.role || 'gabriel');

                showDashboard(data.teacher, data.role);
                inputPin.value = '';
                await syncFromWorker();
            } else {
                loginError.textContent = data.error || '🚨 PIN incorreto. Tente novamente.';
                loginError.classList.remove('hidden');
                inputPin.value = '';
                inputPin.focus();
            }
        } catch (err) {
            console.error('Erro na autenticação:', err);
            loginError.textContent = '🚨 Falha ao conectar ao servidor de validação. Verifique a rede.';
            loginError.classList.remove('hidden');
        } finally {
            btnSubmit.disabled = false;
            btnSubmit.textContent = 'Entrar';
        }
    }

    /**
     * Exibe a interface do painel
     */
    function showDashboard(teacherName, role) {
        loginSection.classList.add('hidden');
        adminSection.classList.remove('hidden');

        if (role === 'sandro' || (teacherName && teacherName.toLowerCase().includes('sandro'))) {
            adminBadge.textContent = 'Área do Prof. Sandro';
            adminBadge.className = 'admin-badge badge-sandro';
        } else {
            adminBadge.textContent = 'Área do Prof. Gabriel';
            adminBadge.className = 'admin-badge badge-gabriel';
        }

        // Ambos os painéis visíveis para os professores
        panelGabriel.classList.remove('hidden');
        panelSandro.classList.remove('hidden');

        // Carrega estado local inicial instantâneo
        renderCheckboxes(getLocalState());
    }

    /**
     * Atualiza o estado dos checkboxes com base no objeto de visibilidade
     */
    function renderCheckboxes(visibilityState) {
        const checkboxes = document.querySelectorAll('[data-visibility-tool]');
        checkboxes.forEach(box => {
            const toolId = box.getAttribute('data-visibility-tool');
            box.checked = config.getEffectiveVisibility(toolId, visibilityState);
        });
    }

    /**
     * Lê o estado local de cache
     */
    function getLocalState() {
        try {
            const raw = localStorage.getItem(config.STORAGE_KEY);
            return raw ? JSON.parse(raw) : {};
        } catch (e) {
            return {};
        }
    }

    /**
     * Atualiza o indicador visual de sincronização
     */
    function setSyncStatus(status, text) {
        if (!syncDot || !syncText) return;
        syncText.textContent = text;
        if (status === 'syncing') {
            syncDot.style.background = '#eab308';
        } else if (status === 'success') {
            syncDot.style.background = '#10b981';
        } else if (status === 'error') {
            syncDot.style.background = '#ef4444';
        }
    }

    /**
     * Sincroniza os checkboxes com a nuvem (Worker KV)
     */
    async function syncFromWorker() {
        setSyncStatus('syncing', 'Sincronizando com a nuvem...');
        try {
            const response = await fetch(`${config.WORKER_LOCKS_API_URL}/api/tools-visibility`, {
                method: 'GET',
                cache: 'no-store',
                headers: { 'Accept': 'application/json' }
            });

            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const data = await response.json();
            const remoteState = data.visibilityState || data.tools || {};

            // Atualiza cache local
            localStorage.setItem(config.STORAGE_KEY, JSON.stringify(remoteState));

            // Aplica aos checkboxes
            renderCheckboxes(remoteState);

            const lastUpdatedInfo = data.updatedBy ? ` (Por: ${data.updatedBy})` : '';
            setSyncStatus('success', `Sincronizado com a nuvem${lastUpdatedInfo}`);
        } catch (err) {
            console.warn('Falha ao sincronizar com Worker:', err);
            setSyncStatus('error', 'Modo Offline (Usando cache local)');
        }
    }

    /**
     * Configura o ouvinte de alteração para cada toggle
     */
    const checkboxes = document.querySelectorAll('[data-visibility-tool]');
    checkboxes.forEach(box => {
        box.addEventListener('change', async (e) => {
            const toolId = e.target.getAttribute('data-visibility-tool');
            const isVisible = e.target.checked;
            await handleToggleChange(toolId, isVisible, e.target);
        });
    });

    /**
     * Salva a alteração no Worker e no cache local
     */
    async function handleToggleChange(toolId, isVisible, checkboxEl) {
        const token = sessionStorage.getItem(SESSION_TOKEN_KEY);
        if (!token) {
            alert('Sessão expirada. Faça login novamente com seu PIN.');
            location.reload();
            return;
        }

        // Atualização otimista imediata no localStorage
        const currentState = getLocalState();
        currentState[toolId] = isVisible;
        localStorage.setItem(config.STORAGE_KEY, JSON.stringify(currentState));
        window.dispatchEvent(new Event('storage'));

        setSyncStatus('syncing', `Salvando ${toolId}...`);

        try {
            const response = await fetch(`${config.WORKER_LOCKS_API_URL}/api/tools-visibility`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`
                },
                body: JSON.stringify({
                    toolId: toolId,
                    isVisible: isVisible,
                    visibilityState: {
                        [toolId]: isVisible
                    }
                })
            });

            if (!response.ok) {
                if (response.status === 401) {
                    alert('Sessão expirada ou não autorizada. Faça login novamente.');
                    sessionStorage.removeItem(SESSION_TOKEN_KEY);
                    location.reload();
                    return;
                }
                throw new Error(`HTTP ${response.status}`);
            }

            const data = await response.json();
            const savedState = data.visibilityState || data.tools || currentState;
            localStorage.setItem(config.STORAGE_KEY, JSON.stringify(savedState));
            window.dispatchEvent(new Event('storage'));

            setSyncStatus('success', 'Alteração sincronizada com sucesso! ✅');
        } catch (err) {
            console.error('Erro ao enviar alteração para o Worker:', err);
            setSyncStatus('error', '⚠️ Erro ao salvar online (salvo apenas localmente)');
        }
    }
}
