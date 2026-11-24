#pragma once

#include <string>

#include <drogon/HttpController.h>

#include "features/buysell/wallet/contacts/ContactRepository.h"

namespace features::buysell::wallet
{
class ContactController : public drogon::HttpController<ContactController>
{
  public:
    METHOD_LIST_BEGIN
    ADD_METHOD_TO(ContactController::list, "/v1/contacts", drogon::Get, "core::auth::AuthFilter");
    ADD_METHOD_TO(ContactController::add, "/v1/contacts", drogon::Post, "core::auth::AuthFilter");
    ADD_METHOD_TO(ContactController::remove, "/v1/contacts/{1}", drogon::Delete, "core::auth::AuthFilter");
    METHOD_LIST_END

    drogon::Task<drogon::HttpResponsePtr> list(drogon::HttpRequestPtr request);
    drogon::Task<drogon::HttpResponsePtr> add(drogon::HttpRequestPtr request);
    drogon::Task<drogon::HttpResponsePtr> remove(drogon::HttpRequestPtr request, std::string contactId);

  private:
    ContactRepository contacts_;
};
}
