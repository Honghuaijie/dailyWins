package server

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"dailyWins-service/internal/auth"
	"dailyWins-service/internal/biz"
	"dailyWins-service/internal/service"
	"dailyWins-service/internal/testutil"
	"github.com/go-kratos/kratos/v2/log"
	"github.com/google/uuid"
)

func newDailyServer(t *testing.T) (*httptest.Server, *testutil.Store) {
	t.Helper()
	return newDailyServerWithRegistration(t, false, "")
}

func newDailyServerWithRegistration(t *testing.T, enabled bool, browserOrigin string) (*httptest.Server, *testutil.Store) {
	t.Helper()
	store := testutil.NewStore()
	hash, err := auth.HashPassword("test-password-long")
	if err != nil {
		t.Fatal(err)
	}
	store.Accounts[1] = &biz.Account{ID: 1, Username: "owner", PasswordHash: hash}
	origins := []string{"http://allowed.example"}
	if browserOrigin != "" {
		origins = append(origins, browserOrigin)
	}
	options := &auth.Options{Secret: strings.Repeat("s", 32), TTL: time.Hour, Origins: origins, RegistrationEnabled: enabled}
	accounts, err := biz.NewAccountUsecase(store, options)
	if err != nil {
		t.Fatal(err)
	}
	svc := service.NewDailyWinsService(accounts, biz.NewTaskUsecase(store, store), options)
	server := httptest.NewServer(NewHTTPServer(nil, svc, options, log.NewStdLogger(io.Discard)))
	t.Cleanup(server.Close)
	return server, store
}
func call(t *testing.T, url, method string, body interface{}, cookie *http.Cookie, token, origin string, protect bool) (int, map[string]interface{}, []*http.Cookie) {
	t.Helper()
	raw, _ := json.Marshal(body)
	req, _ := http.NewRequest(method, url, bytes.NewReader(raw))
	req.Header.Set("Content-Type", "application/json")
	if protect {
		req.Header.Set("X-Daily-Wins", "1")
	}
	if cookie != nil {
		req.AddCookie(cookie)
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	if origin != "" {
		req.Header.Set("Origin", origin)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	result := map[string]interface{}{}
	json.NewDecoder(resp.Body).Decode(&result)
	return resp.StatusCode, result, resp.Cookies()
}

func TestRegistrationDisabledByDefault(t *testing.T) {
	ts, _ := newDailyServer(t)
	status, result, _ := call(t, ts.URL+"/v1/public/auth/registrationStatus", "GET", nil, nil, "", "", false)
	if status != http.StatusOK || result["data"].(map[string]interface{})["enabled"] != false {
		t.Fatalf("registration should be disabled by default: %d %v", status, result)
	}
	status, _, _ = call(t, ts.URL+"/v1/public/auth/register", "POST", map[string]string{"username": "visitor", "password": "a-visitor-password"}, nil, "", "", true)
	if status != http.StatusForbidden {
		t.Fatalf("disabled registration accepted a request: %d", status)
	}
}

func TestPublicRegistration(t *testing.T) {
	ts, store := newDailyServerWithRegistration(t, true, "")
	status, result, _ := call(t, ts.URL+"/v1/public/auth/registrationStatus", "GET", nil, nil, "", "", false)
	if status != http.StatusOK || result["data"].(map[string]interface{})["enabled"] != true {
		t.Fatalf("registration flag unavailable: %d %v", status, result)
	}
	regURL := ts.URL + "/v1/public/auth/register"
	password := "a-visitor-password"
	for _, invalid := range []map[string]string{
		{"username": " ", "password": password},
		{"username": "visitor", "password": strings.Repeat("长", 25)},
	} {
		if status, _, _ := call(t, regURL, "POST", invalid, nil, "", "", true); status != http.StatusBadRequest {
			t.Fatalf("invalid registration: want 400, got %d", status)
		}
	}
	status, result, cookies := call(t, regURL, "POST", map[string]string{"username": " visitor ", "password": password}, nil, "", "", true)
	if status != http.StatusOK || len(cookies) != 0 {
		t.Fatalf("registration should create an account without signing in: %d %v", status, result)
	}
	account, err := store.FindAccount(context.Background(), "visitor")
	if err != nil || account == nil || account.ID == 1 || !auth.CheckPassword(account.PasswordHash, password) {
		t.Fatalf("new account or bcrypt hash missing: %v", err)
	}
	status, _, _ = call(t, regURL, "POST", map[string]string{"username": "visitor", "password": "another-password"}, nil, "", "", true)
	if status != http.StatusConflict {
		t.Fatalf("duplicate registration: want 409, got %d", status)
	}
	for _, code := range []int{http.StatusOK, http.StatusTooManyRequests} {
		status, _, _ = call(t, regURL, "POST", map[string]string{"username": "another-visitor", "password": password}, nil, "", "", true)
		if status != code {
			t.Fatalf("registration limit: want %d, got %d", code, status)
		}
	}
	status, _, cookies = call(t, ts.URL+"/v1/public/auth/login", "POST", map[string]string{"username": "visitor", "password": password}, nil, "", "", true)
	if status != http.StatusOK || len(cookies) != 1 {
		t.Fatalf("new account could not log in: %d", status)
	}
}

func TestBrowserAccountMismatchRejectsTasks(t *testing.T) {
	ts, _ := newDailyServer(t)
	_, _, cookies := call(t, ts.URL+"/v1/public/auth/login", "POST", map[string]string{"username": "owner", "password": "test-password-long"}, nil, "", "", true)
	for _, action := range []string{"list?from=2026-10-01&to=2026-10-31", "create"} {
		method := "GET"
		var body io.Reader
		if action == "create" {
			method = "POST"
			payload, err := json.Marshal(map[string]string{"id": uuid.NewString(), "requestId": uuid.NewString(), "name": "other account's draft", "date": "2026-10-10"})
			if err != nil {
				t.Fatal(err)
			}
			body = bytes.NewReader(payload)
		}
		req, err := http.NewRequest(method, ts.URL+"/v1/user/tasks/"+action, body)
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Daily-Wins", "1")
		req.Header.Set("X-Daily-Wins-Account", "2")
		req.AddCookie(cookies[0])
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		resp.Body.Close()
		if resp.StatusCode != http.StatusUnauthorized {
			t.Errorf("%s with another account's cookie: want 401, got %d", action, resp.StatusCode)
		}
	}
}
func TestDailyHTTPAuthenticationAndSecurity(t *testing.T) {
	ts, _ := newDailyServer(t)
	status, _, _ := call(t, ts.URL+"/v1/user/tasks/list?from=2026-10-01&to=2026-10-31", "GET", nil, nil, "", "", false)
	if status != 401 {
		t.Fatal("anonymous tasks allowed", status)
	}
	login := map[string]interface{}{"username": "owner", "password": "test-password-long"}
	status, _, _ = call(t, ts.URL+"/v1/public/auth/login", "POST", login, nil, "", "", false)
	if status != 403 {
		t.Fatal("missing CSRF accepted")
	}
	status, _, _ = call(t, ts.URL+"/v1/public/auth/login", "POST", login, nil, "", "http://evil.example", true)
	if status != 403 {
		t.Fatal("untrusted origin accepted")
	}
	status, result, cookies := call(t, ts.URL+"/v1/public/auth/login", "POST", login, nil, "", "http://allowed.example", true)
	if status != 200 || len(cookies) != 1 || !cookies[0].HttpOnly || cookies[0].SameSite != http.SameSiteLaxMode || result["data"].(map[string]interface{})["token"] != "" {
		t.Fatalf("invalid browser login: %d %+v", status, result)
	}
	cookie := cookies[0]
	status, _, _ = call(t, ts.URL+"/v1/user/auth/me", "GET", nil, cookie, "", "", false)
	if status != 200 {
		t.Fatal("cookie rejected", status)
	}
	status, _, _ = call(t, ts.URL+"/v1/user/auth/logout", "POST", map[string]interface{}{}, cookie, "", "", true)
	if status != 200 {
		t.Fatal("logout failed")
	}
	status, _, _ = call(t, ts.URL+"/v1/user/auth/me", "GET", nil, cookie, "", "", false)
	if status != 401 {
		t.Fatal("logout did not revoke")
	}
	login["bearer"] = true
	status, result, _ = call(t, ts.URL+"/v1/public/auth/login", "POST", login, nil, "", "", true)
	token := result["data"].(map[string]interface{})["token"].(string)
	status, _, _ = call(t, ts.URL+"/v1/user/auth/me", "GET", nil, nil, token, "", false)
	if status != 200 {
		t.Fatal("bearer rejected")
	}
	for _, path := range []string{"/v1/users/create", "/v1/users/list", "/v1/users/avatarUpload"} {
		status, _, _ = call(t, ts.URL+path, "POST", map[string]interface{}{}, nil, "", "", true)
		if status != 404 {
			t.Fatal("template route exposed", path, status)
		}
	}
	status, _, _ = call(t, ts.URL+"/v1/user/tasks/create", "POST", map[string]interface{}{"unknown": true}, nil, token, "", true)
	if status != 400 {
		t.Fatal("unknown field accepted")
	}
}
func TestDailyHTTPTaskLifecycle(t *testing.T) {
	ts, _ := newDailyServer(t)
	_, _, cookies := call(t, ts.URL+"/v1/public/auth/login", "POST", map[string]interface{}{"username": "owner", "password": "test-password-long"}, nil, "", "", true)
	cookie := cookies[0]
	id := uuid.NewString()
	payload := map[string]interface{}{"id": id, "requestId": uuid.NewString(), "name": "补记昨天", "date": "2026-10-16", "done": true, "note": "备注"}
	status, result, _ := call(t, ts.URL+"/v1/user/tasks/create", "POST", payload, cookie, "", "", true)
	if status != 200 {
		t.Fatalf("create %d %+v", status, result)
	}
	status, _, _ = call(t, ts.URL+"/v1/user/tasks/create", "POST", payload, cookie, "", "", true)
	if status != 200 {
		t.Fatal("retry failed")
	}
	status, result, _ = call(t, ts.URL+"/v1/user/tasks/list?from=2026-10-01&to=2026-10-31", "GET", nil, cookie, "", "", false)
	if status != 200 || len(result["data"].(map[string]interface{})["items"].([]interface{})) != 1 {
		t.Fatal("duplicate created")
	}
	status, _, _ = call(t, ts.URL+"/v1/user/tasks/move", "POST", map[string]interface{}{"id": id, "requestId": uuid.NewString(), "version": 1, "date": "2027-01-01"}, cookie, "", "", true)
	if status != 409 {
		t.Fatal("completed moved")
	}
	status, _, _ = call(t, ts.URL+"/v1/user/tasks/delete", "POST", map[string]interface{}{"id": id, "requestId": uuid.NewString(), "version": 1}, cookie, "", "", true)
	if status != 200 {
		t.Fatal("delete failed")
	}
	status, _, _ = call(t, ts.URL+"/v1/user/tasks/restore", "POST", map[string]interface{}{"id": id, "requestId": uuid.NewString(), "version": 2}, cookie, "", "", true)
	if status != 200 {
		t.Fatal("restore failed")
	}
}
func TestLoginFailureLimit(t *testing.T) {
	ts, _ := newDailyServer(t)
	for i := 0; i < 6; i++ {
		status, _, _ := call(t, ts.URL+"/v1/public/auth/login", "POST", map[string]interface{}{"username": "missing", "password": "wrong-password"}, nil, "", "", true)
		want := 401
		if i == 5 {
			want = 429
		}
		if status != want {
			t.Fatalf("attempt %d: %d", i, status)
		}
	}
}
