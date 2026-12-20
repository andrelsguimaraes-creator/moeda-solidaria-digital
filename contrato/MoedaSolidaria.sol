// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// Moeda Solidária Digital — moeda social lastreada 1:1 em real e AUTOGERIDA.
/// Não existe dono: quem decide é o conselho, uma pessoa = um voto, maioria.
/// - Só nasce moeda quando um emissor autorizado registra a entrada de reais.
/// - Quem troca de volta por reais deixa uma parte (taxa de saída) no fundo
///   solidário, que fica neste contrato e só sai por decisão do conselho.
/// - Toda proposta, voto e uso do fundo fica gravado e é público.
/// Duas casas decimais: 100 unidades = 1,00.
contract MoedaSolidaria {
    string public name;
    string public symbol;
    uint8 public constant decimals = 2;
    uint256 public totalSupply;

    bool public pausada;
    uint256 public taxaSaida = 200;                 // centésimos de % (200 = 2%)
    uint256 public constant TAXA_MAXIMA = 500;      // teto de 5%
    uint256 public constant PRAZO_VOTACAO = 30 days;
    uint256 public constant PRAZO_CONTESTACAO = 7 days;

    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    mapping(address => bool) public emissor;        // opera o caixa: emite e cadastra comércio
    mapping(address => string) public comercio;

    mapping(address => bool) public conselheiro;
    mapping(address => string) public nomeConselheiro;
    address[] private _conselho;

    // tipos de proposta
    uint8 constant INCLUIR_CONSELHEIRO = 1; // alvo, texto = nome
    uint8 constant RETIRAR_CONSELHEIRO = 2; // alvo
    uint8 constant DEFINIR_EMISSOR = 3;     // alvo, valor 1 = pode, 0 = não pode
    uint8 constant TAXA_DE_SAIDA = 4;       // valor em centésimos de %
    uint8 constant USAR_FUNDO = 5;          // alvo recebe valor do fundo, texto = finalidade
    uint8 constant PAUSAR = 6;              // valor 1 = pausar, 0 = liberar
    uint8 constant RECUPERAR_CARTEIRA = 7;  // saldo de alvo vai para destino, após o prazo

    // estados
    uint8 constant ABERTA = 0;
    uint8 constant APROVADA = 1;
    uint8 constant REJEITADA = 2;
    uint8 constant AGUARDANDO = 3; // aprovada, esperando o prazo de contestação
    uint8 constant CONTESTADA = 4;
    uint8 constant VENCIDA = 5;

    struct Proposta {
        uint8 tipo;
        uint8 estado;
        address autor;
        address alvo;
        address destino;
        uint256 valor;
        string texto;
        uint32 sim;
        uint32 nao;
        uint64 criada;
        uint64 liberaEm;
    }
    Proposta[] private _propostas;
    mapping(uint256 => mapping(address => bool)) public votou;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);
    event Emissao(address indexed para, uint256 valor, string referencia);
    event Resgate(address indexed de, uint256 valor, string referencia, uint256 taxa);
    event ComercioCadastrado(address indexed conta, string nome);
    event PropostaCriada(uint256 indexed id, uint8 tipo, address indexed autor);
    event Voto(uint256 indexed id, address indexed quem, bool favor);
    event Decisao(uint256 indexed id, uint8 estado);
    event Pausa(bool pausada);

    modifier soConselho() { require(conselheiro[msg.sender], "so o conselho"); _; }
    modifier ativa() { require(!pausada, "moeda pausada"); _; }

    constructor(string memory nome_, string memory simbolo_, string memory nomeFundador) {
        name = nome_;
        symbol = simbolo_;
        conselheiro[msg.sender] = true;
        nomeConselheiro[msg.sender] = nomeFundador;
        _conselho.push(msg.sender);
        emissor[msg.sender] = true;
    }

    // ---------- uso do dia a dia ----------
    function transfer(address to, uint256 value) external ativa returns (bool) {
        _mover(msg.sender, to, value);
        return true;
    }

    function approve(address spender, uint256 value) external returns (bool) {
        allowance[msg.sender][spender] = value;
        emit Approval(msg.sender, spender, value);
        return true;
    }

    function transferFrom(address from, address to, uint256 value) external ativa returns (bool) {
        uint256 a = allowance[from][msg.sender];
        require(a >= value, "sem autorizacao");
        if (a != type(uint256).max) allowance[from][msg.sender] = a - value;
        _mover(from, to, value);
        return true;
    }

    /// Troca moeda por reais. A taxa de saída fica no fundo solidário; o resto
    /// é destruído e o emissor paga esse valor líquido em reais.
    function resgatar(uint256 valor, string calldata referencia) external ativa {
        require(balanceOf[msg.sender] >= valor, "saldo insuficiente");
        uint256 taxa = (valor * taxaSaida) / 10000;
        uint256 liquido = valor - taxa;
        balanceOf[msg.sender] -= valor;
        if (taxa > 0) {
            balanceOf[address(this)] += taxa;
            emit Transfer(msg.sender, address(this), taxa);
        }
        totalSupply -= liquido;
        emit Transfer(msg.sender, address(0), liquido);
        emit Resgate(msg.sender, liquido, referencia, taxa);
    }

    // ---------- caixa (emissores autorizados pelo conselho) ----------
    function emitir(address para, uint256 valor, string calldata referencia) external ativa {
        require(emissor[msg.sender], "so emissor");
        require(para != address(0), "destino invalido");
        totalSupply += valor;
        balanceOf[para] += valor;
        emit Transfer(address(0), para, valor);
        emit Emissao(para, valor, referencia);
    }

    function cadastrarComercio(address conta, string calldata nome) external {
        require(emissor[msg.sender], "so emissor");
        comercio[conta] = nome; // nome vazio = tirar da lista
        emit ComercioCadastrado(conta, nome);
    }

    // ---------- conselho ----------
    /// Qualquer conselheiro pode parar a moeda numa emergência.
    /// Liberar de novo exige votação.
    function pausarEmergencia() external soConselho {
        pausada = true;
        emit Pausa(true);
    }

    function propor(uint8 tipo, address alvo, address destino, uint256 valor, string calldata texto)
        external soConselho returns (uint256 id)
    {
        require(tipo >= INCLUIR_CONSELHEIRO && tipo <= RECUPERAR_CARTEIRA, "tipo invalido");
        if (tipo == TAXA_DE_SAIDA) require(valor <= TAXA_MAXIMA, "taxa acima do teto");
        if (tipo == DEFINIR_EMISSOR || tipo == PAUSAR) require(valor <= 1, "valor invalido");
        if (tipo != TAXA_DE_SAIDA && tipo != PAUSAR) require(alvo != address(0), "falta a carteira");
        if (tipo == INCLUIR_CONSELHEIRO) require(bytes(texto).length > 0, "falta o nome");
        if (tipo == USAR_FUNDO) require(valor > 0 && bytes(texto).length > 0, "falta valor ou finalidade");
        if (tipo == RECUPERAR_CARTEIRA) require(destino != address(0) && destino != alvo, "falta a carteira nova");
        id = _propostas.length;
        _propostas.push(Proposta(tipo, ABERTA, msg.sender, alvo, destino, valor, texto, 0, 0, uint64(block.timestamp), 0));
        emit PropostaCriada(id, tipo, msg.sender);
        _votar(id, true);
    }

    function votar(uint256 id, bool favor) external soConselho {
        _votar(id, favor);
    }

    /// Conclui a recuperação de carteira depois do prazo de contestação.
    function executar(uint256 id) external {
        Proposta storage p = _propostas[id];
        require(p.estado == AGUARDANDO, "nao esta aguardando");
        require(block.timestamp >= p.liberaEm, "prazo de contestacao em curso");
        p.estado = APROVADA;
        uint256 saldo = balanceOf[p.alvo];
        if (saldo > 0) _mover(p.alvo, p.destino, saldo);
        emit Decisao(id, APROVADA);
    }

    /// O dono da carteira "perdida" cancela a recuperação com a própria chave.
    function contestar(uint256 id) external {
        Proposta storage p = _propostas[id];
        require(p.estado == AGUARDANDO, "nao esta aguardando");
        require(msg.sender == p.alvo, "so o dono da carteira");
        p.estado = CONTESTADA;
        emit Decisao(id, CONTESTADA);
    }

    // ---------- leitura ----------
    function conselho() external view returns (address[] memory) { return _conselho; }
    function totalPropostas() external view returns (uint256) { return _propostas.length; }
    function proposta(uint256 id) external view returns (Proposta memory) { return _propostas[id]; }
    function fundo() external view returns (uint256) { return balanceOf[address(this)]; }

    // ---------- interno ----------
    function _votar(uint256 id, bool favor) internal {
        Proposta storage p = _propostas[id];
        require(p.estado == ABERTA, "votacao encerrada");
        if (block.timestamp > p.criada + PRAZO_VOTACAO) {
            p.estado = VENCIDA;
            emit Decisao(id, VENCIDA);
            return;
        }
        require(!votou[id][msg.sender], "voce ja votou");
        votou[id][msg.sender] = true;
        if (favor) p.sim++; else p.nao++;
        emit Voto(id, msg.sender, favor);
        uint256 n = _conselho.length;
        if (uint256(p.sim) * 2 > n) {
            if (p.tipo == RECUPERAR_CARTEIRA) {
                p.estado = AGUARDANDO;
                p.liberaEm = uint64(block.timestamp + PRAZO_CONTESTACAO);
                emit Decisao(id, AGUARDANDO);
            } else {
                p.estado = APROVADA;
                _aplicar(p);
                emit Decisao(id, APROVADA);
            }
        } else if (uint256(p.nao) * 2 >= n) {
            p.estado = REJEITADA;
            emit Decisao(id, REJEITADA);
        }
    }

    function _aplicar(Proposta storage p) internal {
        if (p.tipo == INCLUIR_CONSELHEIRO) {
            require(!conselheiro[p.alvo], "ja e do conselho");
            conselheiro[p.alvo] = true;
            nomeConselheiro[p.alvo] = p.texto;
            _conselho.push(p.alvo);
        } else if (p.tipo == RETIRAR_CONSELHEIRO) {
            require(conselheiro[p.alvo], "nao e do conselho");
            require(_conselho.length > 1, "o conselho nao pode ficar vazio");
            conselheiro[p.alvo] = false;
            for (uint256 i = 0; i < _conselho.length; i++) {
                if (_conselho[i] == p.alvo) {
                    _conselho[i] = _conselho[_conselho.length - 1];
                    _conselho.pop();
                    break;
                }
            }
        } else if (p.tipo == DEFINIR_EMISSOR) {
            emissor[p.alvo] = p.valor == 1;
        } else if (p.tipo == TAXA_DE_SAIDA) {
            taxaSaida = p.valor;
        } else if (p.tipo == USAR_FUNDO) {
            _mover(address(this), p.alvo, p.valor);
        } else if (p.tipo == PAUSAR) {
            pausada = p.valor == 1;
            emit Pausa(pausada);
        }
    }

    function _mover(address from, address to, uint256 value) internal {
        require(to != address(0), "destino invalido");
        require(balanceOf[from] >= value, "saldo insuficiente");
        balanceOf[from] -= value;
        balanceOf[to] += value;
        emit Transfer(from, to, value);
    }
}
