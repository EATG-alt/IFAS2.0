#include <algorithm>
#include <array>
#include <atomic>
#include <cerrno>
#include <cctype>
#include <csignal>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <ctime>
#include <iostream>
#include <mutex>
#include <sstream>
#include <string>
#include <thread>
#include <utility>
#include <vector>

#include <netinet/in.h>
#include <sys/select.h>
#include <sys/socket.h>
#include <sys/time.h>
#include <unistd.h>

#ifdef __QNXNTO__
#include <sys/dispatch.h>
#include <sys/neutrino.h>
#endif

namespace {
constexpr int kPort = 8080;
constexpr std::size_t kMaxRequestBytes = 16 * 1024;
constexpr std::size_t kMaxEvents = 10;
constexpr char kServiceName[] = "ifas-events";
std::atomic<bool> running{true};
std::mutex eventsMutex;

struct Event {
  std::string id;
  std::string type;
  std::string severity;
  std::string crop;
  std::string message;
  std::string timestamp;
};

std::vector<Event> events;

#ifdef __QNXNTO__
enum class Operation : int { Health = 1, ListEvents = 2, AddEvent = 3 };
struct BrokerMessage {
  int operation;
  char type[96];
  char severity[16];
  char crop[128];
  char message[512];
  char timestamp[40];
};
struct BrokerReply {
  int status;
  char body[12 * 1024];
};
int brokerConnection = -1;

void wakeBroker() {
  if (brokerConnection == -1) return;
  BrokerMessage message{};
  BrokerReply reply{};
  MsgSend(brokerConnection, &message, sizeof(message), &reply, sizeof(reply));
}
#endif

std::string jsonEscape(const std::string& value) {
  std::ostringstream result;
  for (const unsigned char character : value) {
    switch (character) {
      case '"': result << "\\\""; break;
      case '\\': result << "\\\\"; break;
      case '\b': result << "\\b"; break;
      case '\f': result << "\\f"; break;
      case '\n': result << "\\n"; break;
      case '\r': result << "\\r"; break;
      case '\t': result << "\\t"; break;
      default:
        if (character < 0x20) {
          result << ' ';
        } else {
          result << character;
        }
    }
  }
  return result.str();
}

std::string jsonString(const std::string& json, const std::string& key) {
  const std::string marker = "\"" + key + "\"";
  const auto keyPosition = json.find(marker);
  if (keyPosition == std::string::npos) return {};
  const auto colon = json.find(':', keyPosition + marker.size());
  if (colon == std::string::npos) return {};
  const auto openingQuote = json.find('"', colon + 1);
  if (openingQuote == std::string::npos) return {};

  std::string value;
  bool escaped = false;
  for (std::size_t index = openingQuote + 1; index < json.size(); ++index) {
    const char character = json[index];
    if (escaped) {
      switch (character) {
        case 'n': value.push_back('\n'); break;
        case 'r': value.push_back('\r'); break;
        case 't': value.push_back('\t'); break;
        default: value.push_back(character); break;
      }
      escaped = false;
    } else if (character == '\\') {
      escaped = true;
    } else if (character == '"') {
      return value;
    } else {
      value.push_back(character);
    }
  }
  return {};
}

std::string eventsJson() {
  std::lock_guard<std::mutex> lock(eventsMutex);
  std::ostringstream result;
  result << '[';
  for (std::size_t index = 0; index < events.size(); ++index) {
    if (index != 0) result << ',';
    const auto& event = events[index];
    result << "{\"id\":\"" << jsonEscape(event.id) << "\","
           << "\"type\":\"" << jsonEscape(event.type) << "\","
           << "\"severity\":\"" << jsonEscape(event.severity) << "\","
           << "\"crop\":\"" << jsonEscape(event.crop) << "\","
           << "\"message\":\"" << jsonEscape(event.message) << "\","
           << "\"timestamp\":\"" << jsonEscape(event.timestamp) << "\"}";
  }
  result << ']';
  return result.str();
}

Event parseEvent(const std::string& body) {
  Event event;
  event.id = jsonString(body, "id");
  event.type = jsonString(body, "type");
  event.severity = jsonString(body, "severity");
  event.crop = jsonString(body, "crop");
  event.message = jsonString(body, "message");
  event.timestamp = jsonString(body, "timestamp");
  if (event.id.empty()) event.id = std::to_string(std::time(nullptr));
  if (event.timestamp.empty()) event.timestamp = "unknown";
  return event;
}

bool validEvent(const Event& event) {
  return !event.type.empty() && !event.message.empty() &&
         (event.severity == "high" || event.severity == "medium" ||
          event.severity == "low");
}

std::string addEvent(Event event) {
  if (!validEvent(event)) return {};
  std::lock_guard<std::mutex> lock(eventsMutex);
  events.insert(events.begin(), std::move(event));
  if (events.size() > kMaxEvents) events.resize(kMaxEvents);
  return "{\"accepted\":true}";
}

std::string healthJson() {
  std::lock_guard<std::mutex> lock(eventsMutex);
  return "{\"status\":\"online\",\"service\":\"IFAS QNX Event Service\","
         "\"version\":\"0.1.0\",\"eventCount\":" +
         std::to_string(events.size()) + "}";
}

std::string trim(std::string value) {
  const auto first = std::find_if_not(value.begin(), value.end(),
      [](unsigned char character) { return std::isspace(character); });
  const auto last = std::find_if_not(value.rbegin(), value.rend(),
      [](unsigned char character) { return std::isspace(character); }).base();
  if (first >= last) return {};
  return std::string(first, last);
}

std::string lower(std::string value) {
  std::transform(value.begin(), value.end(), value.begin(),
      [](unsigned char character) { return static_cast<char>(std::tolower(character)); });
  return value;
}

struct HttpRequest {
  std::string method;
  std::string path;
  std::string body;
};

bool readRequest(int client, HttpRequest& request) {
  std::string data;
  std::array<char, 2048> buffer{};
  std::size_t headerEnd = std::string::npos;
  std::size_t contentLength = 0;
  while (data.size() < kMaxRequestBytes) {
    const auto received = recv(client, buffer.data(), buffer.size(), 0);
    if (received <= 0) return false;
    data.append(buffer.data(), static_cast<std::size_t>(received));
    if (headerEnd == std::string::npos) {
      headerEnd = data.find("\r\n\r\n");
      if (headerEnd == std::string::npos) continue;
      std::istringstream headers(data.substr(0, headerEnd));
      std::string requestLine;
      std::getline(headers, requestLine);
      std::istringstream firstLine(requestLine);
      firstLine >> request.method >> request.path;
      std::string header;
      while (std::getline(headers, header)) {
        const auto separator = header.find(':');
        if (separator != std::string::npos &&
            lower(trim(header.substr(0, separator))) == "content-length") {
          try {
            contentLength = static_cast<std::size_t>(std::stoul(trim(header.substr(separator + 1))));
          } catch (const std::exception&) {
            return false;
          }
        }
      }
      if (contentLength > kMaxRequestBytes - headerEnd - 4) return false;
    }
    if (headerEnd != std::string::npos &&
        data.size() >= headerEnd + 4 + contentLength) {
      request.body = data.substr(headerEnd + 4, contentLength);
      return !request.method.empty() && !request.path.empty();
    }
  }
  return false;
}

struct HttpResponse {
  int status;
  std::string body;
};

HttpResponse routeRequest(const HttpRequest& request) {
  if (request.method == "OPTIONS") return {204, {}};
  if (request.method == "GET" && request.path == "/api/health") {
#ifdef __QNXNTO__
    BrokerMessage message{};
    message.operation = static_cast<int>(Operation::Health);
    BrokerReply reply{};
    if (MsgSend(brokerConnection, &message, sizeof(message), &reply, sizeof(reply)) == -1) {
      return {503, "{\"error\":\"QNX event broker unavailable\"}"};
    }
    return {reply.status, reply.body};
#else
    return {200, healthJson()};
#endif
  }
  if (request.method == "GET" && request.path == "/api/events") {
#ifdef __QNXNTO__
    BrokerMessage message{};
    message.operation = static_cast<int>(Operation::ListEvents);
    BrokerReply reply{};
    if (MsgSend(brokerConnection, &message, sizeof(message), &reply, sizeof(reply)) == -1) {
      return {503, "{\"error\":\"QNX event broker unavailable\"}"};
    }
    return {reply.status, reply.body};
#else
    return {200, eventsJson()};
#endif
  }
  if (request.method == "POST" && request.path == "/api/events") {
    const Event event = parseEvent(request.body);
    if (!validEvent(event)) {
      return {400, "{\"error\":\"type, message, and valid severity are required\"}"};
    }
#ifdef __QNXNTO__
    BrokerMessage message{};
    message.operation = static_cast<int>(Operation::AddEvent);
    std::snprintf(message.type, sizeof(message.type), "%s", event.type.c_str());
    std::snprintf(message.severity, sizeof(message.severity), "%s", event.severity.c_str());
    std::snprintf(message.crop, sizeof(message.crop), "%s", event.crop.c_str());
    std::snprintf(message.message, sizeof(message.message), "%s", event.message.c_str());
    std::snprintf(message.timestamp, sizeof(message.timestamp), "%s", event.timestamp.c_str());
    BrokerReply reply{};
    if (MsgSend(brokerConnection, &message, sizeof(message), &reply, sizeof(reply)) == -1) {
      return {503, "{\"error\":\"QNX event broker unavailable\"}"};
    }
    return {reply.status, reply.body};
#else
    const std::string result = addEvent(event);
    return result.empty() ? HttpResponse{400, "{\"error\":\"invalid event\"}"} : HttpResponse{201, result};
#endif
  }
  return {404, "{\"error\":\"route not found\"}"};
}

void sendResponse(int client, const HttpResponse& response) {
  const char* statusText = response.status == 200 ? "OK" :
      response.status == 201 ? "Created" :
      response.status == 204 ? "No Content" :
      response.status == 400 ? "Bad Request" :
      response.status == 404 ? "Not Found" : "Service Unavailable";
  std::ostringstream header;
  header << "HTTP/1.1 " << response.status << ' ' << statusText << "\r\n"
         << "Content-Type: application/json; charset=utf-8\r\n"
         << "Content-Length: " << response.body.size() << "\r\n"
         << "Access-Control-Allow-Origin: *\r\n"
         << "Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n"
         << "Access-Control-Allow-Headers: Content-Type\r\n"
         << "Connection: close\r\n\r\n";
  const std::string payload = header.str() + response.body;
  std::size_t sent = 0;
  while (sent < payload.size()) {
    const auto count = send(client, payload.data() + sent, payload.size() - sent, 0);
    if (count <= 0) break;
    sent += static_cast<std::size_t>(count);
  }
}

void serveHttp() {
  const int server = socket(AF_INET, SOCK_STREAM, 0);
  if (server == -1) {
    std::perror("socket");
    running = false;
#ifdef __QNXNTO__
    wakeBroker();
#endif
    return;
  }
  int reuse = 1;
  setsockopt(server, SOL_SOCKET, SO_REUSEADDR, &reuse, sizeof(reuse));
  sockaddr_in address{};
  address.sin_family = AF_INET;
  address.sin_addr.s_addr = htonl(INADDR_ANY);
  address.sin_port = htons(kPort);
  if (bind(server, reinterpret_cast<sockaddr*>(&address), sizeof(address)) == -1) {
    std::perror("bind");
    close(server);
    running = false;
#ifdef __QNXNTO__
    wakeBroker();
#endif
    return;
  }
  if (listen(server, 8) == -1) {
    std::perror("listen");
    close(server);
    running = false;
#ifdef __QNXNTO__
    wakeBroker();
#endif
    return;
  }
  std::cout << "IFAS event service listening on port " << kPort << std::endl;
  while (running) {
    fd_set readable;
    FD_ZERO(&readable);
    FD_SET(server, &readable);
    timeval wait{1, 0};
    const int ready = select(server + 1, &readable, nullptr, nullptr, &wait);
    if (ready == -1) {
      if (errno == EINTR) continue;
      if (running) std::perror("select");
      break;
    }
    if (ready == 0) continue;
    const int client = accept(server, nullptr, nullptr);
    if (client == -1) {
      if (errno == EINTR) continue;
      if (running) std::perror("accept");
      break;
    }
    timeval timeout{5, 0};
    setsockopt(client, SOL_SOCKET, SO_RCVTIMEO, &timeout, sizeof(timeout));
    HttpRequest request;
    if (readRequest(client, request)) {
      sendResponse(client, routeRequest(request));
    } else {
      sendResponse(client, {400, "{\"error\":\"invalid or oversized request\"}"});
    }
    close(client);
  }
  close(server);
}

#ifdef __QNXNTO__
void runBroker(name_attach_t* attachment) {
  while (running) {
    BrokerMessage message{};
    const int receiveId = MsgReceive(attachment->chid, &message, sizeof(message), nullptr);
    if (receiveId == -1) {
      if (errno == EINTR) continue;
      if (running) std::perror("MsgReceive");
      break;
    }
    BrokerReply reply{};
    switch (static_cast<Operation>(message.operation)) {
      case Operation::Health:
        reply.status = 200;
        std::snprintf(reply.body, sizeof(reply.body), "%s", healthJson().c_str());
        break;
      case Operation::ListEvents:
        reply.status = 200;
        std::snprintf(reply.body, sizeof(reply.body), "%s", eventsJson().c_str());
        break;
      case Operation::AddEvent: {
        Event event{std::to_string(std::time(nullptr)), message.type, message.severity,
                    message.crop, message.message, message.timestamp};
        const std::string result = addEvent(std::move(event));
        reply.status = result.empty() ? 400 : 201;
        std::snprintf(reply.body, sizeof(reply.body), "%s",
                      result.empty() ? "{\"error\":\"invalid event\"}" : result.c_str());
        break;
      }
      default:
        reply.status = 400;
        std::snprintf(reply.body, sizeof(reply.body), "%s", "{\"error\":\"invalid operation\"}");
        break;
    }
    if (MsgReply(receiveId, EOK, &reply, sizeof(reply)) == -1 && errno != ESRCH) {
      std::perror("MsgReply");
    }
  }
}
#endif

void stopService(int) {
  running = false;
}
}  // namespace

int main() {
  std::signal(SIGINT, stopService);
  std::signal(SIGTERM, stopService);
#ifdef __QNXNTO__
  name_attach_t* attachment = name_attach(nullptr, kServiceName, 0);
  if (attachment == nullptr) {
    std::perror("name_attach");
    return EXIT_FAILURE;
  }
  brokerConnection = name_open(kServiceName, 0);
  if (brokerConnection == -1) {
    std::perror("name_open");
    name_detach(attachment, 0);
    return EXIT_FAILURE;
  }
  std::thread httpThread(serveHttp);
  std::cout << "IFAS QNX IPC broker '" << kServiceName << "' ready" << std::endl;
  runBroker(attachment);
  running = false;
  name_close(brokerConnection);
  name_detach(attachment, 0);
  if (httpThread.joinable()) httpThread.join();
#else
  std::cerr << "Warning: running with the Linux development IPC fallback; build with the QNX SDP for the QNX message-passing broker." << std::endl;
  serveHttp();
#endif
  return EXIT_SUCCESS;
}
