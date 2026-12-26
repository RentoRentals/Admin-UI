#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"

idea="/Applications/IntelliJ IDEA.app/Contents"
jdk25=""
for home in "${JAVA_HOME:-}" "$idea/jbr/Contents/Home" "$( /usr/libexec/java_home -v 25 2>/dev/null || true )"; do
    if [ -x "$home/bin/javac" ] && "$home/bin/javac" -version 2>&1 | grep -Eq '^javac 25([.]|$)'; then
        jdk25="$home"
        break
    fi
done
if [ -z "$jdk25" ]; then
    echo "Set JAVA_HOME to a JDK 25 installation." >&2
    exit 1
fi
export JAVA_HOME="$jdk25"
java="$JAVA_HOME/bin/java"
maven=$(command -v mvn || true)
maven=${maven:-"$idea/plugins/maven-plugin/lib/maven3/bin/mvn"}
if [[ ! -x "$maven" ]]; then
  echo "Install Maven and set JAVA_HOME to JDK 25." >&2
  exit 1
fi

profile=local-no-auth
services=(Dealer Admin)
if [[ "${1:-}" == "--auth" ]]; then
  profile=local
  services=(rento-auth Dealer Admin)
fi
"$maven" -B -ntp -Dmaven.test.skip=true package

export RENTO_DATABASE_URL="${RENTO_DATABASE_URL:-jdbc:postgresql://127.0.0.1:5432/rento}"
export RENTO_DEALER_SERVICE_URL=http://127.0.0.1:8080
pids=()
stop_services() {
  for pid in "${pids[@]}"; do kill "$pid" 2>/dev/null || true; done
  wait
}
trap stop_services EXIT
trap 'exit 130' INT TERM

for service in "${services[@]}"; do
  port=8080
  if [[ "$service" == Admin ]]; then port=8081; fi
  if [[ "$service" == rento-auth ]]; then port=8083; fi
  jars=("$service-service/target/"*-service-*.jar)
  if [[ ${#jars[@]} != 1 || ! -f "${jars[0]}" ]]; then
    echo "Expected one $service service JAR. Run Maven clean package first." >&2
    exit 1
  fi
  "$java" -XX:ActiveProcessorCount=2 -jar "${jars[0]}" \
    --spring.profiles.active="$profile" --server.address=127.0.0.1 --server.port="$port" &
  pids+=("$!")
done

# macOS ships Bash 3 without wait -n.
while true; do
  for pid in "${pids[@]}"; do
    if ! kill -0 "$pid" 2>/dev/null; then
      echo "A local service exited. Check the startup logs above." >&2
      exit 1
    fi
  done
  sleep 2
done
