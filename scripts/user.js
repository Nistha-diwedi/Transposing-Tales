var PROXY_BASE = (window.APP_CONFIG && window.APP_CONFIG.PROXY_BASE || '').replace(/\/$/, '');


document.getElementById("loginForm").addEventListener("submit", function(event) {
    event.preventDefault();
    const formData = new FormData(this);
    const name = formData.get("name");
    const phone = formData.get("phone");
    const email = formData.get("email");

    const combinationofphoneandname = phone + name;

    localStorage.setItem('nameofuser', name);
    localStorage.setItem('phoneofuser', phone);
    localStorage.setItem('emailofuser', email);
    localStorage.setItem('combinationofphoneandname', combinationofphoneandname);

    var redirected = false;
    function goHome() {
        if (redirected) return;
        redirected = true;
        window.location.href = "index.html";
    }
    var fallbackTimer = setTimeout(function() {
        console.warn("Database did not respond in time; continuing without it.");
        goHome();
    }, 2500);

    const userPath = '/db/users/' + encodeURIComponent(combinationofphoneandname) + '.json';

    fetch(PROXY_BASE + userPath)
        .then(function(res) { return res.json(); })
        .then(function(existing) {
            if (existing) {
                goHome();
                return;
            }
            return fetch(PROXY_BASE + userPath, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: name, phone: phone, email: email })
            }).then(goHome);
        })
        .catch(function(error) {
            console.error("Database request failed; continuing without it:", error);
            goHome();
        })
        .finally(function() {
            clearTimeout(fallbackTimer);
        });

});
