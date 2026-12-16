CC ?= cc
CFLAGS ?= -std=c11 -O2 -Wall -Wextra -Werror
SRC = ../MayRua/wash_core.c ../MayRua/modbus_tcp.c

may_rua_host: may_rua_host.c $(SRC) ../MayRua/wash_core.h ../MayRua/modbus_tcp.h
	$(CC) $(CFLAGS) -o $@ may_rua_host.c $(SRC)

clean:
	rm -f may_rua_host

.PHONY: clean
