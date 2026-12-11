// Буйруқ: Word плагинини шу компьютерга уловчи кичик дастур (реестрга ёзади, админ ҳуқуқи керак эмас).
// Йиғиш: GOOS=windows GOARCH=amd64 go build -ldflags "-s -w" -o install-word-addin.exe .
package main

import (
	"bufio"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

const (
	defaultURL = "https://prikaz.testuchun.uz/addin/manifest.xml"
	addinID    = "b4c1f0e2-6d1a-4c53-9e37-5a0f2c1d8a41"
	regKey     = `HKCU\Software\Microsoft\Office\16.0\WEF\Developer`
)

func pause() {
	fmt.Print("\nEnter ни босинг…")
	bufio.NewReader(os.Stdin).ReadString('\n')
}

func fail(msg string, err error) {
	fmt.Println("\nХАТО:", msg)
	if err != nil {
		fmt.Println(err)
	}
	pause()
	os.Exit(1)
}

func main() {
	dir := filepath.Join(os.Getenv("LOCALAPPDATA"), "BuyruqAddin")
	if len(os.Args) > 1 && os.Args[1] == "--uninstall" {
		exec.Command("reg", "delete", regKey, "/v", addinID, "/f").Run()
		os.RemoveAll(dir)
		fmt.Println("Ўчирилди. Word ни қайта очинг.")
		pause()
		return
	}
	url := defaultURL
	if len(os.Args) > 1 {
		url = os.Args[1]
	}
	fmt.Println("Манифест юкланяпти:", url)
	c := &http.Client{Timeout: 30 * time.Second}
	resp, err := c.Get(url)
	if err != nil {
		fail("серверга уланиб бўлмади (интернет ёки манзилни текширинг)", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		fail(fmt.Sprintf("сервер %d қайтарди: сервер янгиланганми?", resp.StatusCode), nil)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil || !strings.Contains(string(body), addinID) {
		fail("олинган файл Буйруқ манифести эмас", err)
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		fail("папка яратилмади", err)
	}
	path := filepath.Join(dir, "manifest.xml")
	if err := os.WriteFile(path, body, 0o644); err != nil {
		fail("файл ёзилмади", err)
	}
	if out, err := exec.Command("reg", "add", regKey, "/v", addinID, "/t", "REG_SZ", "/d", path, "/f").CombinedOutput(); err != nil {
		fail("реестрга ёзилмади (корпоратив сиёсат тақиқлаши мумкин): "+string(out), err)
	}
	fmt.Println("\nТайёр. Word ни тўлиқ ёпиб, қайта очинг.")
	fmt.Println("Кейин: Вставка → Надстройки → Мои надстройки → Developer Add-ins → Буйруқ.")
	pause()
}
