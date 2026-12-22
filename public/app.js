const API_BASE = '';

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function resolveImage(img, fallback = 'https://via.placeholder.com/150') {
    if (!img || typeof img !== 'string') {
        return fallback;
    }
    if (img.startsWith('http://') || img.startsWith('https://')) {
        return img;
    }
    if (img.startsWith('/')) {
        return `${API_BASE}${img}`;
    }
    return `${API_BASE}/images/${img}`;
}

function showToast(message, type = 'info') {
    const toast = document.createElement('div');
    toast.innerText = message;
    toast.style.position = 'fixed';
    toast.style.bottom = '24px';
    toast.style.left = '50%';
    toast.style.transform = 'translateX(-50%)';
    toast.style.background = type === 'error' ? '#b42318' : type === 'success' ? '#1e6b34' : '#222';
    toast.style.color = 'white';
    toast.style.padding = '12px 20px';
    toast.style.borderRadius = '8px';
    toast.style.boxShadow = '0 4px 16px rgba(0, 0, 0, 0.2)';
    toast.style.zIndex = '9999';
    toast.style.fontSize = '14px';
    toast.style.maxWidth = '90vw';
    toast.style.textAlign = 'center';
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 2600);
}

function showConfirmDialog(message) {
    return new Promise((resolve) => {
        const overlay = document.createElement('div');
        overlay.className = 'modal';
        overlay.style.display = 'flex';
        overlay.innerHTML = `
            <div class="modal-content" style="max-width: 360px;">
                <h3 style="margin:0 0 8px; color:#333;">Confirm Action</h3>
                <p style="margin:0 0 16px; color:#555; font-size:14px; line-height:1.5;">${escapeHtml(message)}</p>
                <div class="modal-actions">
                    <button type="button" class="cancel-btn" data-choice="cancel">Keep</button>
                    <button type="button" class="place-btn" data-choice="ok">Confirm</button>
                </div>
            </div>
        `;
        const cleanup = (result) => {
            overlay.remove();
            resolve(result);
        };
        overlay.querySelector('[data-choice="cancel"]').addEventListener('click', () => cleanup(false));
        overlay.querySelector('[data-choice="ok"]').addEventListener('click', () => cleanup(true));
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) cleanup(false);
        });
        document.body.appendChild(overlay);
    });
}

async function logoutUser() {
    await fetch(`${API_BASE}/logout`, {
        method: 'POST',
        credentials: 'include'
    });
    localStorage.removeItem('user_name');
    window.location.href = '/?logout=success';
}

const CART_ICON_SVG = `<svg class="cart-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/></svg>`;

async function initHeader() {
    const header = document.getElementById('siteHeader') || document.querySelector('header');
    if (!header) return;

    header.innerHTML = `
        <div class="logo">CERAMIC STUDIO</div>
        <nav>
            <ul>
                <li><a href="./index.html">Home</a></li>
                <li><a href="./index.html#product-list">Shop</a></li>
                <li><a href="./orders.html">My Orders</a></li>
                <li><a href="./index.html#map">Contact</a></li>
            </ul>
        </nav>
        <div class="user-account" id="userAccount">
            <a href="login.html" class="account-btn">Log In</a>
            <a href="register.html" class="account-btn register-btn">Register</a>
            <a href="cart.html" class="cart-btn" aria-label="Shopping cart">${CART_ICON_SVG}<span id="cartCount">0</span></a>
        </div>
    `;

    try {
        const res = await fetch(`${API_BASE}/session`, { credentials: 'include' });
        if (!res.ok) return;
        const data = await res.json();
        if (data.loggedIn) {
            if (data.role === 'admin') {
                const nav = header.querySelector('nav');
                if (nav) {
                    nav.innerHTML = `
                        <ul>
                            <li><a href="./admin.html">Dashboard</a></li>
                            <li><a href="./index.html">Storefront</a></li>
                        </ul>
                    `;
                }
                const userAccount = document.getElementById('userAccount');
                if (userAccount) {
                    userAccount.innerHTML = `
                        <span class="admin-badge">Store Admin</span>
                        <span class="welcome-user">${escapeHtml(data.customer_name)}</span>
                        <button type="button" onclick="logoutUser()" class="account-btn" style="cursor:pointer;">Logout</button>
                    `;
                }
                return;
            }
            const userAccount = document.getElementById('userAccount');
            if (userAccount) {
                userAccount.innerHTML = `
                    <span class="welcome-user">Welcome, ${escapeHtml(data.customer_name)}</span>
                    <button type="button" onclick="logoutUser()" class="account-btn" style="cursor:pointer;">Logout</button>
                    <a href="cart.html" class="cart-btn" aria-label="Shopping cart">${CART_ICON_SVG}<span id="cartCount">0</span></a>
                `;
            }
            const countRes = await fetch(`${API_BASE}/cart/count`, { credentials: 'include' });
            if (countRes.ok) {
                const countData = await countRes.json();
                const badge = document.getElementById('cartCount');
                if (badge) badge.innerText = countData.count;
            }
        }
    } catch (err) {
        console.log('Header session check error:', err);
    }
}

document.addEventListener('DOMContentLoaded', initHeader);
