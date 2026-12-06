package auth

import (
	"fmt"
	"unicode/utf8"

	"golang.org/x/crypto/bcrypt"
)

// 限制字节长度，避免 bcrypt 的 72 字节截断边界。
func ValidatePassword(password string) error {
	if utf8.RuneCountInString(password) < 6 || len(password) > 72 {
		return fmt.Errorf("密码至少 6 个字符，且不超过 72 字节")
	}
	return nil
}

func HashPassword(password string) (string, error) {
	if err := ValidatePassword(password); err != nil {
		return "", err
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(password), 12)
	return string(hash), err
}

func CheckPassword(hash, password string) bool {
	return len(password) <= 72 && bcrypt.CompareHashAndPassword([]byte(hash), []byte(password)) == nil
}
