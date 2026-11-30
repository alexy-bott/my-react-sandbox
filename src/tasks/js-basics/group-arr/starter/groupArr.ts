// Условие: требуется написать функцию, которая группирует данные по переданному ключу, результатом должен быть объект
//Входные данные:
const cars = [
    { brand: "Lada", model: "2110" },
    { brand: "Lada", model: "Нива" },
    { brand: "Mazda", model: "RX8" },
    { brand: "BMW", model: "M3" },
];

// Ожидаемый результат:
// {
//     Lada: [
//         { brand: "Lada", model: "2110" },
//         { brand: "Lada", model: "Нива" }
//     ],
//     Mazda: [
//         { brand: "Mazda", model: "RX8" }
//     ],
//     BMW: [
//         { brand: "BMW", model: "M3" }
//     ]
// }

const groupArr = <T>(arr: T[], key: keyof T) => {

}
