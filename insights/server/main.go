// Subvators Insights server.
// A pinned build of PocketBase (MIT, https://pocketbase.io) that also serves the web apps in ../web.
package main

import (
	"log"
	"os"
	"strings"

	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/plugins/jsvm"
	"github.com/pocketbase/pocketbase/plugins/migratecmd"
)

func main() {
	app := pocketbase.New()

	var publicDir string
	app.RootCmd.PersistentFlags().StringVar(&publicDir, "publicDir", "../web", "folder with the Collect and Insights web apps")

	// Collections and rules live in pb_migrations; small server rules live in pb_hooks (both JavaScript).
	// They are read from the folder the server is started in, so data can live elsewhere (--dir).
	jsvm.MustRegister(app, jsvm.Config{MigrationsDir: "pb_migrations", HooksDir: "pb_hooks"})
	migratecmd.MustRegister(app, app.RootCmd, migratecmd.Config{
		TemplateLang: migratecmd.TemplateLangJS,
		Dir:          "pb_migrations",
		Automigrate:  strings.HasPrefix(os.Args[0], os.TempDir()), // only while developing with "go run"
	})

	app.OnServe().BindFunc(func(se *core.ServeEvent) error {
		se.Router.GET("/{path...}", apis.Static(os.DirFS(publicDir), false))
		return se.Next()
	})

	if err := app.Start(); err != nil {
		log.Fatal(err)
	}
}
