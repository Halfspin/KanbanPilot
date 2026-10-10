from app import db


def login(client, password="password"):
    return client.post("/api/login", json={"username": "user", "password": password})


def test_me_requires_login(client):
    assert client.get("/api/me").status_code == 401


def test_login_sets_session(client):
    response = login(client)
    assert response.status_code == 200
    assert response.json() == {"username": "user"}
    assert "session" in response.cookies
    assert client.get("/api/me").json() == {"username": "user"}


def test_wrong_password_rejected(client):
    response = login(client, password="wrong")
    assert response.status_code == 401
    assert client.get("/api/me").status_code == 401


def test_unknown_user_rejected(client):
    response = client.post("/api/login", json={"username": "nobody", "password": "password"})
    assert response.status_code == 401


def test_logout_clears_session(client):
    login(client)
    assert client.post("/api/logout").status_code == 200
    assert client.get("/api/me").status_code == 401


def test_password_is_hashed(client):
    with db.connect() as conn:
        stored = conn.execute("SELECT password_hash FROM users WHERE username = 'user'").fetchone()[0]
    assert stored.startswith("scrypt$")
    assert "password" not in stored
    assert db.verify_password("password", stored)
    assert not db.verify_password("wrong", stored)
