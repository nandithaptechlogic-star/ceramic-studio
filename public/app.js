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

function showToast(message) {
    const toast = document.createElement('div');
    toast.innerText = message;
    toast.style.position = 'fixed';
    toast.style.bottom = '20px';
    toast.style.left = '50%';
    toast.style.transform = 'translateX(-50%)';
    toast.style.background = '#333';
    toast.style.color = 'white';
    toast.style.padding = '12px 18px';
    toast.style.borderRadius = '8px';
    toast.style.zIndex = '9999';
    toast.style.fontSize = '14px';
    toast.style.opacity = '0.95';
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 2000);
}

async function logoutUser() {
    await fetch(`${API_BASE}/logout`, {
        method: 'POST',
        credentials: 'include'
    });
    localStorage.removeItem('user_name');
    window.location.href = '/?logout=success';
}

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
            <a href="cart.html" class="cart-btn">🛒 <span id="cartCount">0</span></a>
        </div>
    `;

    try {
        const res = await fetch(`${API_BASE}/session`, { credentials: 'include' });
        if (!res.ok) return;
        const data = await res.json();
        if (data.loggedIn) {
            const userAccount = document.getElementById('userAccount');
            if (userAccount) {
                userAccount.innerHTML = `
                    <span class="welcome-user">Welcome, ${escapeHtml(data.customer_name)}</span>
                    <button type="button" onclick="logoutUser()" class="account-btn" style="cursor:pointer;">Logout</button>
                    <a href="cart.html" class="cart-btn">🛒 <span id="cartCount">0</span></a>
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
