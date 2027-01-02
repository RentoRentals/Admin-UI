# RENTO Dealer, Admin and Auth backend

Open the Codespace root pom.xml in IntelliJ to import the Maven reactor. It uses Java 25 and Spring Boot 4.2.1. Keep the module directory names below.

| Directory | Maven artifact | Local role |
| --- | --- | --- |
| Rento-service-support | backend-foundation | Shared backend library |
| Dealer-service | dealer-service | 127.0.0.1 port 8080, dealer schema |
| Admin-service | admin-service | 127.0.0.1 port 8081, admin schema |
| rento-auth-service | rento-auth-service | 127.0.0.1 port 8083, auth schema |

## Start locally

Use PostgreSQL at `127.0.0.1:5432/rento`. Flyway auto-run is disabled. Apply only missing migrations from each module’s `src/main/resources/db/migration` in numerical order with the matching schema on the search path. Dealer needs V1–V15, Admin V1 and Auth V1–V3. Default logins are `rento_dealer`, `rento_admin` and `rento_auth`. Override with `RENTO_DATABASE_URL` and the corresponding `RENTO_<DEALER|ADMIN|AUTH>_DB_USERNAME` and `_DB_PASSWORD` variables.

For Android, run `./run-local.sh --auth` from this directory or start Auth, Dealer and Admin with their shared IntelliJ configurations. Use one method at a time. All three use the `local` profile. The launcher packages with JDK 25 and Maven, skips tests and stops all three on Ctrl+C.

Run `npm --prefix Dealer-Admin-UI run android` in a second terminal. Follow the [Android setup](Dealer-Admin-UI/README.md) for prerequisites. The local debug app displays the test OTP. For optional local Admin setup, set `RENTO_LOCAL_ADMIN_EMAIL` and `RENTO_LOCAL_ADMIN_PASSWORD` before starting Auth.

Running `./run-local.sh` without `--auth` starts only Dealer and Admin in legacy `local-no-auth` mode. This accepts spoofable development headers. Use it only for isolated checks on a trusted developer machine.

## Verify

For the bundled macOS tools, run the following in the reactor root.

```sh
export JAVA_HOME="/Applications/IntelliJ IDEA.app/Contents/jbr/Contents/Home"
export PATH="$JAVA_HOME/bin:/Applications/IntelliJ IDEA.app/Contents/plugins/maven-plugin/lib/maven3/bin:$PATH"
mvn verify
curl -fsS http://127.0.0.1:8080/actuator/health
curl -fsS http://127.0.0.1:8081/actuator/health
curl -fsS http://127.0.0.1:8083/actuator/health
```

If opening a service by itself, refresh the local parent and library with `mvn -pl :rento-dealer-admin-backend,:backend-foundation install` from this directory first. See the [Dealer guide](Dealer-service/README.md) for dashboard requests and the [Admin guide](Admin-service/README.md) for review APIs.
